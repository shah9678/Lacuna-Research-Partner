import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import Nav from "../components/Nav";
import { ActionButton, Empty, SkeletonRows } from "../components/ui";
import { useToast } from "../components/Toast";
import { api } from "../api/client";

/**
 * Project list.
 *
 * The previous version showed "loading…" and then a bare list of titles. Two
 * changes matter here: the empty state now teaches the product instead of
 * apologising for having no data, and each card carries a tiny generated
 * constellation so a list of projects reads as a set of *maps* rather than a
 * set of strings. The thumbnail is decorative and says so — it is seeded from
 * the project id, not from the real corpus, because fetching every project's
 * map to draw a 60px sketch would be absurd.
 */

const EXAMPLES = [
  { title: "Tau aggregation kinetics",
    q: "What limits the rate of tau fibril nucleation in vivo?" },
  { title: "Robustness under data scarcity",
    q: "Do robust training objectives degrade more gracefully than standard ones when data is scarce?" },
  { title: "Gut microbiome and sleep",
    q: "How does gut microbiota composition affect sleep architecture?" },
];

export default function Dashboard() {
  const [projects, setProjects] = useState(null);
  const [title, setTitle] = useState("");
  const [question, setQuestion] = useState("");
  const [creating, setCreating] = useState(false);
  const navigate = useNavigate();
  const toast = useToast();

  useEffect(() => {
    api.projects().then(setProjects).catch((e) => {
      toast.error("Could not load projects", e.message);
      setProjects([]);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const create = async (e) => {
    e.preventDefault();
    if (!title.trim()) return;
    setCreating(true);
    try {
      const p = await api.createProject(title.trim(), question.trim());
      navigate(`/app/project/${p.id}`);
    } catch (err) {
      toast.error("Could not create project", err.message);
    } finally {
      setCreating(false);
    }
  };

  const useExample = (ex) => { setTitle(ex.title); setQuestion(ex.q); };

  return (
    <>
      <Nav />
      <main className="container" style={{ paddingBlock: "var(--s10) var(--s16)" }}>
        <div className="grid stack-md" style={{
          gridTemplateColumns: "1fr 380px", gap: "var(--s10)", alignItems: "start",
        }}>
          <div style={{ minWidth: 0 }}>
            <div className="eyebrow" style={{ marginBottom: 10 }}>Your questions</div>
            <h1 className="h-sect" style={{ marginBottom: "var(--s6)" }}>Projects</h1>

            {projects === null ? (
              <SkeletonRows rows={3} height={92} />
            ) : projects.length === 0 ? (
              <div className="card" style={{ borderStyle: "dashed" }}>
                <Empty icon="◎" title="Start with a question you already know well">
                  That is the honest way to evaluate this. Point it at your own subfield —
                  if the map matches what you already know, the parts that surprise you are
                  worth a look. Pick an example on the right, or write your own.
                </Empty>
              </div>
            ) : (
              <div className="grid stagger" style={{ gap: "var(--s3)" }}>
                {projects.map((p) => (
                  <ProjectCard key={p.id} project={p}
                               onOpen={() => navigate(`/app/project/${p.id}`)} />
                ))}
              </div>
            )}
          </div>

          <div className="card" style={{ position: "sticky", top: 90 }}>
            <h2 style={{ fontSize: "var(--t-lg)", marginBottom: 4 }}>New project</h2>
            <p className="dim" style={{ fontSize: "var(--t-base)", marginBottom: "var(--s5)" }}>
              One project is one research question. Sharper questions make sharper maps —
              a corpus spanning several subfields projects badly.
            </p>

            <form onSubmit={create}>
              <label style={{ marginBottom: "var(--s4)", display: "block" }}>
                <span className="field-label">Title</span>
                <input value={title} onChange={(e) => setTitle(e.target.value)}
                       placeholder="Tau aggregation kinetics" maxLength={200} />
              </label>
              <label style={{ marginBottom: "var(--s5)", display: "block" }}>
                <span className="field-label">Research question (optional)</span>
                <textarea rows={3} value={question} onChange={(e) => setQuestion(e.target.value)}
                          placeholder="What limits the rate of tau fibril nucleation in vivo?" />
              </label>
              <ActionButton className="btn btn-primary btn-block" busy={creating}
                            busyLabel="Creating…" disabled={!title.trim()}>
                Open project
              </ActionButton>
            </form>

            <div style={{ marginTop: "var(--s6)", paddingTop: "var(--s5)", borderTop: "1px solid var(--line)" }}>
              <div className="mono faint" style={{ fontSize: "var(--t-xs)", marginBottom: 10 }}>
                OR START FROM AN EXAMPLE
              </div>
              <div className="stack gap2">
                {EXAMPLES.map((ex) => (
                  <button key={ex.title} type="button" onClick={() => useExample(ex)}
                          className="card-hover" style={{
                            textAlign: "left", cursor: "pointer", padding: "9px 12px",
                            border: "1px solid var(--line)", borderRadius: "var(--r-sm)",
                            background: "transparent", fontSize: "var(--t-base)",
                          }}>
                    {ex.title}
                    <span className="dim" style={{ display: "block", fontSize: "var(--t-xs)", marginTop: 2 }}>
                      {ex.q}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </main>
    </>
  );
}

function ProjectCard({ project, onOpen }) {
  const when = useMemo(() => {
    if (!project.created_at) return "";
    const d = new Date(project.created_at);
    const days = Math.floor((Date.now() - d) / 86400000);
    if (days === 0) return "today";
    if (days === 1) return "yesterday";
    if (days < 30) return `${days} days ago`;
    return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  }, [project.created_at]);

  return (
    <button onClick={onOpen} className="card card-hover" style={{
      textAlign: "left", cursor: "pointer", width: "100%",
      display: "flex", gap: "var(--s5)", alignItems: "center",
      padding: "var(--s5)",
    }}>
      <Constellation seed={project.id} />
      <span style={{ minWidth: 0, flex: 1 }}>
        <span className="display" style={{ fontSize: "var(--t-lg)", display: "block" }}>
          {project.title}
        </span>
        <span className="dim" style={{
          fontSize: "var(--t-base)", display: "block", marginTop: 4,
          overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
        }}>
          {project.question || "No question set yet."}
        </span>
        <span className="mono faint" style={{ fontSize: "var(--t-xs)", display: "block", marginTop: 8 }}>
          opened {when}
        </span>
      </span>
      <span aria-hidden="true" style={{ color: "var(--ink-ghost)", fontSize: 18, flex: "none" }}>›</span>
    </button>
  );
}

/**
 * A 64px sketch seeded from the project id — decorative, deterministic, and
 * never mistaken for data because it is too small to read as one.
 */
function Constellation({ seed = "" }) {
  const pts = useMemo(() => {
    let h = 2166136261;
    for (let i = 0; i < seed.length; i++) {
      h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
    }
    const rand = () => {
      h = Math.imul(h ^ (h >>> 15), 2246822507);
      h = Math.imul(h ^ (h >>> 13), 3266489909);
      return ((h ^= h >>> 16) >>> 0) / 4294967296;
    };
    return Array.from({ length: 9 }, () => ({
      x: 8 + rand() * 48, y: 8 + rand() * 48, r: 1.6 + rand() * 2.6,
    }));
  }, [seed]);

  return (
    <svg width="64" height="64" viewBox="0 0 64 64" aria-hidden="true"
         style={{ flex: "none", borderRadius: "var(--r-sm)", background: "var(--bg-inset)",
                  border: "1px solid var(--line)" }}>
      {pts.map((a, i) => pts.slice(i + 1).map((b, j) => {
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        return d < 24 ? (
          <line key={`${i}-${j}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y}
                stroke="#35E0C4" strokeOpacity={(1 - d / 24) * 0.32} strokeWidth="0.7" />
        ) : null;
      }))}
      {pts.map((p, i) => (
        <circle key={i} cx={p.x} cy={p.y} r={p.r}
                fill={i % 4 === 0 ? "#F5B642" : "#35E0C4"} fillOpacity="0.75" />
      ))}
    </svg>
  );
}
