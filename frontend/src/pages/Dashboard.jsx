import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import Nav from "../components/Nav";
import { api } from "../api/client";

export default function Dashboard() {
  const [projects, setProjects] = useState([]);
  const [title, setTitle] = useState("");
  const [question, setQuestion] = useState("");
  const [creating, setCreating] = useState(false);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  const load = () => api.projects().then(setProjects).finally(() => setLoading(false));
  useEffect(() => { load(); }, []);

  const create = async (e) => {
    e.preventDefault();
    if (!title.trim()) return;
    setCreating(true);
    try {
      const p = await api.createProject(title.trim(), question.trim());
      navigate(`/app/project/${p.id}`);
    } finally {
      setCreating(false);
    }
  };

  return (
    <>
      <Nav />
      <main className="container" style={{ padding: "48px 28px 80px" }}>
        <div className="split-2" style={{ display: "grid", gridTemplateColumns: "1fr 380px", gap: 40, alignItems: "start" }}>
          {/* projects */}
          <div>
            <div className="eyebrow" style={{ marginBottom: 12 }}>Your questions</div>
            <h1 style={{ fontSize: 34, marginBottom: 26 }}>Projects</h1>

            {loading ? (
              <p className="dim mono" style={{ fontSize: 13 }}>loading…</p>
            ) : projects.length === 0 ? (
              <div className="card" style={{ borderStyle: "dashed" }}>
                <p className="dim" style={{ margin: 0 }}>
                  No projects yet. A project is one research question — start with the
                  form on the right, then feed it papers.
                </p>
              </div>
            ) : (
              <div style={{ display: "grid", gap: 14 }}>
                {projects.map((p) => (
                  <button key={p.id} onClick={() => navigate(`/app/project/${p.id}`)}
                    className="card"
                    style={{ textAlign: "left", cursor: "pointer", background: "var(--bg-2)",
                             transition: "border-color 0.15s" }}
                    onMouseEnter={(e) => (e.currentTarget.style.borderColor = "var(--teal)")}
                    onMouseLeave={(e) => (e.currentTarget.style.borderColor = "var(--line)")}>
                    <h3 style={{ fontSize: 19, marginBottom: 6 }}>{p.title}</h3>
                    <p className="dim" style={{ fontSize: 14, margin: 0 }}>
                      {p.question || "No question set yet."}
                    </p>
                    <div className="mono" style={{ fontSize: 11, color: "var(--ink-faint)", marginTop: 12 }}>
                      opened {new Date(p.created_at).toLocaleDateString()}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* create */}
          <div className="card" style={{ position: "sticky", top: 90 }}>
            <h3 style={{ fontSize: 19, marginBottom: 4 }}>New project</h3>
            <p className="dim" style={{ fontSize: 13.5, marginBottom: 18 }}>
              Name the question you're chasing. Sharper is better.
            </p>
            <form onSubmit={create}>
              <div style={{ marginBottom: 14 }}>
                <label>Title</label>
                <input value={title} onChange={(e) => setTitle(e.target.value)}
                       placeholder="Robustness under data scarcity" />
              </div>
              <div style={{ marginBottom: 18 }}>
                <label>Research question <span style={{ color: "var(--ink-faint)" }}>(optional)</span></label>
                <textarea rows={3} value={question} onChange={(e) => setQuestion(e.target.value)}
                          placeholder="Do robust training objectives degrade more gracefully than standard ones when data is scarce?" />
              </div>
              <button className="btn btn-primary" disabled={creating}
                      style={{ width: "100%", justifyContent: "center" }}>
                {creating ? "Creating…" : "Open project"}
              </button>
            </form>
          </div>
        </div>
      </main>
    </>
  );
}
