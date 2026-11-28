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
    try {
      const j = await res.json();
      detail = j.detail || detail;
    } catch (_) {}
    const err = new Error(typeof detail === "string" ? detail : "Request failed");
    err.status = res.status;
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
  topup: (credits) => request("/billing/topup", { method: "POST", body: { credits } }),
  changePlan: (plan) => request("/billing/plan", { method: "POST", body: { plan } }),

  // research
  projects: () => request("/research/projects"),
  createProject: (title, question) =>
    request("/research/projects", { method: "POST", body: { title, question } }),
  getProject: (id) => request(`/research/projects/${id}`),
  sources: () => request("/research/sources"),
  search: (query, include_web = false, sources = null, limit = 12) =>
    request("/research/search", { method: "POST", body: { query, include_web, sources, limit } }),
  ingest: (project_id, papers) =>
    request("/research/ingest", { method: "POST", body: { project_id, papers } }),
  gaps: (project_id) => request("/research/gaps", { method: "POST", body: { project_id } }),
  hypotheses: (project_id) =>
    request("/research/hypotheses", { method: "POST", body: { project_id } }),
  experiment: (project_id, hypothesis) =>
    request("/research/experiment", { method: "POST", body: { project_id, hypothesis } }),
  simulate: (project_id, experiment) =>
    request("/research/simulate", { method: "POST", body: { project_id, experiment } }),
  explain: (project_id) => request("/research/explain", { method: "POST", body: { project_id } }),
  draft: (project_id, format) =>
    request("/research/draft", { method: "POST", body: { project_id, format } }),
};

export function setToken(t) {
  if (t) localStorage.setItem("lacuna_token", t);
  else localStorage.removeItem("lacuna_token");
}
