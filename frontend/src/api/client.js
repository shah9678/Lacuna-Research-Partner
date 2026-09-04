const BASE = import.meta.env.VITE_API_URL || "http://localhost:8000";

function token() {
  return localStorage.getItem("lacuna_token");
}

async function request(path, { method = "GET", body, form } = {}) {
  const headers = {};
  const t = token();
  if (t) headers["Authorization"] = `Bearer ${t}`;

  let payload;
  if (form) {
    payload = new URLSearchParams(form).toString();
    headers["Content-Type"] = "application/x-www-form-urlencoded";
  } else if (body !== undefined) {
    payload = JSON.stringify(body);
    headers["Content-Type"] = "application/json";
  }

  const res = await fetch(`${BASE}${path}`, { method, headers, body: payload });
  if (!res.ok) {
    let detail = `${res.status}`;
    let charged = null;
    try {
      const j = await res.json();
      detail = j.detail || detail;
      charged = j.charged;
    } catch (_) {}
    const err = new Error(typeof detail === "string" ? detail : "Request failed");
    err.status = res.status;
    // The backend settles after the work, so a failure means nothing was
    // billed. Surfacing that is worth a field — the previous build charged for
    // failed calls silently, and users have no way to check a ledger mid-task.
    err.charged = charged;
    throw err;
  }
  if (res.status === 204) return null;
  return res.json();
}

export const api = {
  // auth
  signup: (email, password, name) =>
    request("/auth/signup", { method: "POST", body: { email, password, name } }),
  login: (email, password) =>
    request("/auth/login", { method: "POST", form: { username: email, password } }),
  me: () => request("/auth/me"),

  // billing
  pricing: () => request("/billing/pricing"),
  ledger: () => request("/billing/ledger"),
  estimate: (action, units = 1) =>
    request(`/billing/estimate?action=${encodeURIComponent(action)}&units=${units}`,
            { method: "POST" }),
  topup: (credits) => request("/billing/topup", { method: "POST", body: { credits } }),
  changePlan: (plan) => request("/billing/plan", { method: "POST", body: { plan } }),

  // orgs (the Lab plan's shared pool)
  org: () => request("/billing/org"),
  createOrg: (name) => request("/billing/org", { method: "POST", body: { name } }),
  addMember: (email) =>
    request("/billing/org/members", { method: "POST", body: { email } }),
  removeMember: (id) => request(`/billing/org/members/${id}`, { method: "DELETE" }),

  // research
  capabilities: () => request("/research/capabilities"),
  projects: () => request("/research/projects"),
  createProject: (title, question) =>
    request("/research/projects", { method: "POST", body: { title, question } }),
  getProject: (id) => request(`/research/projects/${id}`),

  search: (query, limit = 15) =>
    request("/research/search", { method: "POST", body: { query, limit } }),
  ingest: (project_id, papers, fetch_full_text = true) =>
    request("/research/ingest", {
      method: "POST", body: { project_id, papers, fetch_full_text },
    }),

  // Computed — no model, no key required.
  gaps: (project_id) => request("/research/gaps", { method: "POST", body: { project_id } }),
  power: (params) => request("/research/power", { method: "POST", body: params }),

  // Interpretation — needs a reasoning provider.
  interpretGaps: (project_id) =>
    request("/research/gaps/interpret", { method: "POST", body: { project_id } }),
  hypotheses: (project_id, void_id = "") =>
    request("/research/hypotheses", { method: "POST", body: { project_id, void_id } }),
  experiment: (project_id, hypothesis) =>
    request("/research/experiment", { method: "POST", body: { project_id, hypothesis } }),
  explain: (project_id) => request("/research/explain", { method: "POST", body: { project_id } }),
  draft: (project_id, format) =>
    request("/research/draft", { method: "POST", body: { project_id, format } }),
};

export function setToken(t) {
  if (t) localStorage.setItem("lacuna_token", t);
  else localStorage.removeItem("lacuna_token");
}
