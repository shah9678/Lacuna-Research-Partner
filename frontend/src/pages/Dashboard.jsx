import { useEffect, useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import Nav from "../components/Nav";
import { api } from "../api/client";
import { useAuth } from "../store/AuthContext";

const EXAMPLES = [
  { title: "Robustness under data scarcity", question: "Do robust training objectives degrade more gracefully than standard ones when labelled data is scarce?" },
  { title: "Microplastics & gut health", question: "What is known about how microplastic exposure affects the human gut microbiome, and what hasn't been measured?" },
  { title: "Sleep and memory in adolescents", question: "Which mechanisms linking sleep loss to memory consolidation in adolescents remain untested?" },
  { title: "Perovskite solar stability", question: "Where are the gaps in long-term stability studies of perovskite solar cells under real outdoor conditions?" },
];

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? "Burning the midnight oil" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

export default function Dashboard() {
  const { user } = useAuth();
  const [projects, setProjects] = useState([]);
  const [title, setTitle] = useState("");
  const [question, setQuestion] = useState("");
  const [creating, setCreating] = useState(false);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const navigate = useNavigate();

  useEffect(() => {
    api.projects().then(setProjects).catch((e) => setErr(e.message)).finally(() => setLoading(false));
  }, []);

  const create = async (e, preset) => {
    e?.preventDefault();
    const t = (preset?.title ?? title).trim();
    if (!t) return;
    setCreating(true); setErr("");
    try {
      const p = await api.createProject(t, (preset?.question ?? question).trim());
      navigate(`/app/project/${p.id}`);
    } catch (e2) {
      setErr(e2.message || "Couldn't create the project.");
    } finally {
      setCreating(false);
    }
  };

  const first = (user?.name || "").split(" ")[0] || "researcher";

  return (
    <>
      <Nav />
      <main className="container" style={{ padding: "40px 28px 100px" }}>
        {/* header */}
        <section className="fade-up between wrap" style={{ alignItems: "flex-end", marginBottom: 40, gap: 24 }}>
          <div>
            <span className="eyebrow">Your atlas</span>
            <h1 style={{ fontSize: "clamp(34px, 4.6vw, 54px)", marginTop: 14 }}>
              {greeting()}, <span className="serif grad-text">{first}.</span>
            </h1>
            <p className="dim" style={{ fontSize: 17, marginTop: 10, marginBottom: 0 }}>What question are we chasing today?</p>
          </div>
          <div className="row" style={{ gap: 12 }}>
            <Stat n={projects.length} l="projects" />
            <Stat n={user?.credits ?? "—"} l="credits" c="var(--teal)" to="/billing" />
          </div>
        </section>

        {err && <div role="alert" className="card" style={{ borderColor: "rgba(255,107,107,.4)", color: "var(--danger)", padding: "12px 16px", marginBottom: 20 }}>{err}</div>}

        <div className="split-2" style={{ display: "grid", gridTemplateColumns: "1fr 400px", gap: 32, alignItems: "start" }}>
          {/* projects */}
          <div>
            <div className="between" style={{ marginBottom: 16 }}>
              <h2 style={{ fontSize: 22 }}>Projects</h2>
              <span className="mono faint" style={{ fontSize: 12 }}>{projects.length} open</span>
            </div>

            {loading ? (
              <div className="grid-2">{[0, 1].map((i) => <div key={i} className="skeleton" style={{ height: 210 }} />)}</div>
            ) : projects.length === 0 ? (
              <div className="card" style={{ borderStyle: "dashed", textAlign: "center", padding: "48px 28px" }}>
                <Thumb seed={7} big />
                <h3 style={{ fontSize: 22, margin: "18px 0 8px" }}>Your atlas is empty — for now.</h3>
                <p className="dim" style={{ maxWidth: 420, margin: "0 auto 22px" }}>
                  A project is one research question. Start one on the right, or try an example below to see the full loop in minutes.
                </p>
                <div className="row wrap" style={{ justifyContent: "center", gap: 8 }}>
                  {EXAMPLES.slice(0, 3).map((ex) => (
                    <button key={ex.title} className="btn btn-ghost btn-sm" disabled={creating} onClick={() => create(null, ex)}>
                      {ex.title}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="grid-2">
                {projects.map((p, i) => (
                  <button key={p.id} onClick={() => navigate(`/app/project/${p.id}`)}
                          className="card card-hover fade-up"
                          style={{ textAlign: "left", cursor: "pointer", padding: 0, overflow: "hidden", color: "inherit", font: "inherit", animationDelay: `${i * 60}ms` }}>
                    <div style={{ height: 120, borderBottom: "1px solid var(--line)", position: "relative", overflow: "hidden" }}>
                      <Thumb seed={p.id * 97 + 13} />
                      <span className="mono" style={{ position: "absolute", left: 14, top: 12, fontSize: 11, color: "var(--ink-faint)" }}>
                        #{String(p.id).padStart(3, "0")}
                      </span>
                    </div>
                    <div style={{ padding: "16px 18px 18px" }}>
                      <h3 style={{ fontSize: 18, marginBottom: 6 }}>{p.title}</h3>
                      <p className="dim" style={{ fontSize: 13.5, margin: 0, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
                        {p.question || "No question set yet."}
                      </p>
                      <div className="between" style={{ marginTop: 14 }}>
                        <span className="mono faint" style={{ fontSize: 11 }}>opened {new Date(p.created_at).toLocaleDateString()}</span>
                        <span className="teal" style={{ fontSize: 13 }}>Open →</span>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* create */}
          <div className="card glow-border" style={{ position: "sticky", top: 90, padding: 26, borderRadius: "var(--r-lg)" }}>
            <h3 style={{ fontSize: 21, marginBottom: 6 }}>New project</h3>
            <p className="dim" style={{ fontSize: 14, marginBottom: 20 }}>Name the question you're chasing. Sharper is better.</p>
            <form onSubmit={create}>
              <div style={{ marginBottom: 14 }}>
                <label htmlFor="np-title">Title</label>
                <input id="np-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Robustness under data scarcity" />
              </div>
              <div style={{ marginBottom: 18 }}>
                <label htmlFor="np-q">Research question <span className="faint">(optional)</span></label>
                <textarea id="np-q" rows={4} value={question} onChange={(e) => setQuestion(e.target.value)}
                          placeholder="Do robust training objectives degrade more gracefully than standard ones when data is scarce?" />
              </div>
              <button className="btn btn-primary" disabled={creating || !title.trim()} style={{ width: "100%" }}>
                {creating ? <><span className="spinner" /> Creating…</> : <>Open project <span className="arrow">→</span></>}
              </button>
            </form>
            <hr className="divider" style={{ margin: "22px 0 16px" }} />
            <div className="mono faint" style={{ fontSize: 11, letterSpacing: ".14em", marginBottom: 10 }}>OR START FROM AN EXAMPLE</div>
            <div style={{ display: "grid", gap: 6 }}>
              {EXAMPLES.map((ex) => (
                <button key={ex.title} type="button" onClick={() => { setTitle(ex.title); setQuestion(ex.question); }}
                        style={{ textAlign: "left", background: "transparent", border: "1px solid var(--line-soft)", borderRadius: 10, padding: "9px 12px", color: "var(--ink-dim)", fontSize: 13.5, cursor: "pointer", font: "inherit" }}
                        onMouseEnter={(e) => (e.currentTarget.style.borderColor = "var(--teal)")}
                        onMouseLeave={(e) => (e.currentTarget.style.borderColor = "var(--line-soft)")}>
                  {ex.title}
                </button>
              ))}
            </div>
          </div>
        </div>

        <p className="mono faint" style={{ fontSize: 12, marginTop: 40, textAlign: "center" }}>
          Credits running low? <Link to="/billing" className="teal">Top up</Link> · every action shows its cost before you run it.
        </p>
      </main>
    </>
  );
}

function Stat({ n, l, c, to }) {
  const inner = (
    <div className="card" style={{ padding: "12px 18px", minWidth: 110 }}>
      <div style={{ fontFamily: "var(--font-display)", fontSize: 26, fontWeight: 700, color: c }}>{n}</div>
      <div className="mono faint" style={{ fontSize: 11 }}>{l}</div>
    </div>
  );
  return to ? <Link to={to}>{inner}</Link> : inner;
}

/** Seeded mini-constellation used as a project thumbnail. */
function Thumb({ seed, big }) {
  let s = seed || 1;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const W = big ? 160 : 400, H = big ? 90 : 120;
  const hue = Math.floor(r() * 4);
  const pal = [["#35E0C4", "#6FB7FF"], ["#8B7CFF", "#FF7EA8"], ["#6FB7FF", "#5BE49B"], ["#35E0C4", "#8B7CFF"]][hue];
  const gx = 0.3 + r() * 0.4, gy = 0.3 + r() * 0.4;
  const pts = Array.from({ length: big ? 16 : 26 }, () => [r(), r()]).filter(([x, y]) => Math.hypot(x - gx, (y - gy) * 0.7) > 0.17);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width={big ? 160 : "100%"} height={big ? 90 : "100%"} preserveAspectRatio="xMidYMid slice" aria-hidden="true"
         style={{ display: "block", margin: big ? "0 auto" : 0, background: `radial-gradient(circle at ${gx * 100}% ${gy * 100}%, rgba(245,182,66,.16), transparent 40%), linear-gradient(135deg, #0D1428, #0A0F1E)` }}>
      {pts.map(([x, y], i) => i > 0 && i % 2 === 0 && (
        <line key={"l" + i} x1={x * W} y1={y * H} x2={pts[i - 1][0] * W} y2={pts[i - 1][1] * H} stroke={pal[0]} strokeOpacity=".22" />
      ))}
      <circle cx={gx * W} cy={gy * H} r={big ? 14 : 18} fill="none" stroke="#F5B642" strokeOpacity=".6" strokeDasharray="2 4" />
      <circle cx={gx * W} cy={gy * H} r="2.5" fill="#FFD98A" />
      {pts.map(([x, y], i) => <circle key={i} cx={x * W} cy={y * H} r={i % 5 === 0 ? 2.8 : 1.8} fill={i % 3 ? pal[0] : pal[1]} opacity=".9" />)}
    </svg>
  );
}
