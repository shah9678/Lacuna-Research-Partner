import { useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import Nav from "../components/Nav";
import GapMap from "../components/viz/GapMap";
import SimChart from "../components/viz/SimChart";
import { api } from "../api/client";
import { useAuth } from "../store/AuthContext";

const STEPS = ["Discover", "Ingest", "Map gaps", "Hypothesize", "Design", "Simulate", "Explain", "Draft"];

export default function Workspace() {
  const { id } = useParams();
  const pid = Number(id);
  const { setCredits } = useAuth();

  const [project, setProject] = useState(null);
  const [costs, setCosts] = useState({});
  const [err, setErr] = useState("");

  // discovery
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [selected, setSelected] = useState({});
  const [busy, setBusy] = useState("");

  const [chosenHyp, setChosenHyp] = useState(null);
  const [draftFormat, setDraftFormat] = useState("grant_aims");

  const load = () => api.getProject(pid).then(setProject);
  useEffect(() => {
    load();
    api.pricing().then((p) => {
      const m = {};
      p.actions.forEach((a) => (m[a.key] = a.credits));
      setCosts(m);
    });
  }, [pid]);

  const artifacts = project?.artifacts || {};
  const papers = project?.papers || [];

  const run = async (label, fn) => {
    setErr(""); setBusy(label);
    try {
      const res = await fn();
      if (res?.credits != null) setCredits(res.credits);
      await load();
      return res;
    } catch (e) {
      setErr(e.message || "Something went wrong.");
    } finally {
      setBusy("");
    }
  };

  const doSearch = () =>
    run("search", async () => {
      const res = await api.search(query, false);
      if (res?.credits != null) setCredits(res.credits);
      setResults(res.papers || []);
      return res;
    });

  const selectedList = useMemo(
    () => (results || []).filter((_, i) => selected[i]),
    [results, selected]
  );

  const doIngest = () =>
    run("ingest", async () => {
      const res = await api.ingest(pid, selectedList);
      setSelected({});
      setResults([]);
      return res;
    });

  const stepDone = {
    Discover: papers.length > 0 || results.length > 0,
    Ingest: papers.length > 0,
    "Map gaps": !!artifacts.gap_analysis,
    Hypothesize: !!artifacts.hypothesis_gen,
    Design: !!artifacts.experiment_design,
    Simulate: !!artifacts.simulation_run,
    Explain: !!artifacts.explain_findings,
  };

  if (!project) {
    return (<><Nav /><div className="container" style={{ padding: 48 }}>
      <span className="mono dim">loading project…</span></div></>);
  }

  return (
    <>
      <Nav />
      <main className="container" style={{ padding: "36px 28px 90px" }}>
        {/* header */}
        <div className="eyebrow" style={{ marginBottom: 12 }}>Project</div>
        <h1 style={{ fontSize: 32, marginBottom: 6 }}>{project.title}</h1>
        {project.question && (
          <p className="dim" style={{ fontSize: 16, maxWidth: 760, marginBottom: 20 }}>
            {project.question}
          </p>
        )}

        {/* step rail */}
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 8 }}>
          {STEPS.map((s, i) => (
            <span key={s} className="mono" style={{
              fontSize: 12, padding: "5px 11px", borderRadius: 999,
              border: "1px solid " + (stepDone[s] ? "var(--teal)" : "var(--line)"),
              color: stepDone[s] ? "var(--teal)" : "var(--ink-faint)",
              background: stepDone[s] ? "rgba(53,224,196,0.06)" : "transparent",
            }}>
              {String(i + 1).padStart(2, "0")} {s}
            </span>
          ))}
        </div>

        {err && (
          <div className="card" style={{ borderColor: "var(--danger)", color: "var(--danger)",
               fontSize: 14, marginTop: 16, padding: "12px 16px" }}>
            {err}
          </div>
        )}

        <div className="split-2" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 22, marginTop: 24 }}>
          {/* ---- Discover + corpus ---- */}
          <Panel step="01" title="Discover" cost={costs.web_search}>
            <div style={{ display: "flex", gap: 8, marginBottom: 14 }}>
              <input value={query} onChange={(e) => setQuery(e.target.value)}
                     placeholder="e.g. robust training under distribution shift"
                     onKeyDown={(e) => e.key === "Enter" && query && doSearch()} />
              <button className="btn btn-primary" disabled={!query || busy}
                      onClick={doSearch} style={{ whiteSpace: "nowrap" }}>
                {busy === "search" ? "…" : "Search"}
              </button>
            </div>

            {results.length > 0 && (
              <>
                <div className="mono" style={{ fontSize: 12, color: "var(--ink-dim)", marginBottom: 10 }}>
                  {results.length} results · select papers to ingest
                </div>
                <div style={{ display: "grid", gap: 8, maxHeight: 300, overflow: "auto", marginBottom: 14 }}>
                  {results.map((p, i) => (
                    <label key={i} style={{
                      display: "flex", gap: 10, alignItems: "flex-start", cursor: "pointer",
                      padding: 11, border: "1px solid var(--line)", borderRadius: 10,
                      background: selected[i] ? "rgba(53,224,196,0.05)" : "var(--bg-inset)",
                    }}>
                      <input type="checkbox" style={{ width: "auto", marginTop: 3 }}
                             checked={!!selected[i]}
                             onChange={() => setSelected((s) => ({ ...s, [i]: !s[i] }))} />
                      <span>
                        <span style={{ fontSize: 14, fontWeight: 500 }}>{p.title}</span>
                        <span className="mono dim" style={{ display: "block", fontSize: 11, marginTop: 3 }}>
                          {p.year} · {p.authors?.slice(0, 60)}
                        </span>
                      </span>
                    </label>
                  ))}
                </div>
                <button className="btn btn-amber" disabled={selectedList.length === 0 || busy}
                        onClick={doIngest}>
                  {busy === "ingest" ? "Ingesting…" :
                   `Ingest ${selectedList.length} paper${selectedList.length === 1 ? "" : "s"} · ${(costs.paper_ingest || 2) * selectedList.length} cr`}
                </button>
              </>
            )}

            {papers.length > 0 && (
              <div style={{ marginTop: results.length ? 20 : 0 }}>
                <div className="mono" style={{ fontSize: 12, color: "var(--ink-dim)", marginBottom: 10 }}>
                  corpus · {papers.length} papers
                </div>
                <div style={{ display: "grid", gap: 6 }}>
                  {papers.map((p) => (
                    <a key={p.id} href={p.url} target="_blank" rel="noreferrer"
                       style={{ fontSize: 13.5, padding: "8px 11px", border: "1px solid var(--line)",
                                borderRadius: 8, display: "block" }}>
                      {p.title}
                      <span className="mono dim" style={{ display: "block", fontSize: 11, marginTop: 2 }}>
                        {p.source} · {p.year}
                      </span>
                    </a>
                  ))}
                </div>
              </div>
            )}
          </Panel>

          {/* ---- Gap map ---- */}
          <Panel step="03" title="Map the gaps" cost={costs.gap_analysis}
                 action={papers.length > 0 && !busy && (
                   <button className="btn btn-ghost" onClick={() => run("gaps", () => api.gaps(pid))}
                           disabled={busy}>
                     {busy === "gaps" ? "Mapping…" : artifacts.gap_analysis ? "Re-map" : "Map gaps"}
                   </button>
                 )}>
            {!artifacts.gap_analysis ? (
              <Empty>Ingest papers, then map the whitespace between them.</Empty>
            ) : (
              <>
                <GapMap data={artifacts.gap_analysis} />
                <p className="dim" style={{ fontSize: 14, marginTop: 14 }}>
                  {artifacts.gap_analysis.summary}
                </p>
                <div style={{ display: "grid", gap: 10, marginTop: 12 }}>
                  {artifacts.gap_analysis.gaps.map((g, i) => (
                    <div key={i} style={{
                      borderLeft: "2px solid var(--amber)", paddingLeft: 12,
                    }}>
                      <div style={{ fontSize: 14.5, fontWeight: 500 }}>{g.title}</div>
                      <div className="dim" style={{ fontSize: 13 }}>{g.why}</div>
                      <div className="mono" style={{ fontSize: 11, color: "var(--amber)", marginTop: 3 }}>
                        confidence {Math.round(g.confidence * 100)}%
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </Panel>

          {/* ---- Hypotheses ---- */}
          <Panel step="04" title="Hypothesize" cost={costs.hypothesis_gen}
                 action={artifacts.gap_analysis && (
                   <button className="btn btn-ghost" disabled={busy}
                           onClick={() => run("hyp", () => api.hypotheses(pid))}>
                     {busy === "hyp" ? "Thinking…" : artifacts.hypothesis_gen ? "Regenerate" : "Generate"}
                   </button>
                 )}>
            {!artifacts.hypothesis_gen ? (
              <Empty>Map gaps first — each gap becomes a testable claim.</Empty>
            ) : (
              <div style={{ display: "grid", gap: 12 }}>
                {artifacts.hypothesis_gen.hypotheses.map((h, i) => {
                  const active = chosenHyp === h.statement;
                  return (
                    <div key={i} className="card" style={{
                      padding: 14, borderColor: active ? "var(--teal)" : "var(--line)",
                    }}>
                      <div style={{ fontSize: 14.5, marginBottom: 6 }}>{h.statement}</div>
                      <div className="dim" style={{ fontSize: 13, marginBottom: 8 }}>{h.rationale}</div>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <span className="mono" style={{ fontSize: 11, color: "var(--ink-dim)" }}>
                          testability: {h.testability} · novelty {Math.round((h.novelty || 0) * 100)}%
                        </span>
                        <button className="btn btn-ghost" style={{ padding: "6px 12px", fontSize: 13 }}
                                onClick={() => setChosenHyp(h.statement)}>
                          {active ? "selected" : "design experiment →"}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Panel>

          {/* ---- Experiment ---- */}
          <Panel step="05" title="Design the experiment" cost={costs.experiment_design}
                 action={chosenHyp && (
                   <button className="btn btn-ghost" disabled={busy}
                           onClick={() => run("exp", () => api.experiment(pid, chosenHyp))}>
                     {busy === "exp" ? "Designing…" : "Design"}
                   </button>
                 )}>
            {!artifacts.experiment_design ? (
              <Empty>Pick a hypothesis, then get a controlled design for it.</Empty>
            ) : (
              <ExperimentView data={artifacts.experiment_design} />
            )}
          </Panel>

          {/* ---- Simulate ---- */}
          <Panel step="06" title="Simulate" cost={costs.simulation_run}
                 action={artifacts.experiment_design && (
                   <button className="btn btn-ghost" disabled={busy}
                           onClick={() => run("sim", () => api.simulate(pid, artifacts.experiment_design))}>
                     {busy === "sim" ? "Running…" : artifacts.simulation_run ? "Re-run" : "Run simulation"}
                   </button>
                 )}>
            {!artifacts.simulation_run ? (
              <Empty>Design an experiment, then simulate its dynamics before committing.</Empty>
            ) : (
              <>
                <SimChart data={artifacts.simulation_run} />
                <div style={{
                  marginTop: 12, padding: "11px 14px", borderRadius: 10,
                  background: artifacts.simulation_run.supports_hypothesis
                    ? "rgba(53,224,196,0.08)" : "rgba(245,182,66,0.08)",
                  border: "1px solid var(--line)", fontSize: 14,
                }}>
                  {artifacts.simulation_run.finding}
                </div>
                <div className="dim mono" style={{ fontSize: 11, marginTop: 8 }}>
                  {artifacts.simulation_run.caveat}
                </div>
              </>
            )}
          </Panel>

          {/* ---- Explain ---- */}
          <Panel step="07" title="Explain the findings" cost={costs.explain_findings}
                 action={Object.keys(artifacts).length > 0 && (
                   <button className="btn btn-primary" disabled={busy}
                           onClick={() => run("explain", () => api.explain(pid))}>
                     {busy === "explain" ? "Synthesizing…" : "Explain"}
                   </button>
                 )}>
            {!artifacts.explain_findings ? (
              <Empty>When you've run some steps, get the honest plain-language synthesis.</Empty>
            ) : (
              <ExplainView data={artifacts.explain_findings} />
            )}
          </Panel>

          {/* ---- Draft a document (Output Mode) ---- */}
          <Panel step="08" title="Draft a document" cost={costs.draft_output} wide
                 action={artifacts.gap_analysis && (
                   <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                     <select value={draftFormat} onChange={(e) => setDraftFormat(e.target.value)}
                             style={{ background: "var(--inset)", color: "var(--ink)",
                                      border: "1px solid var(--line)", borderRadius: 8,
                                      padding: "8px 10px", fontFamily: "var(--font-mono)", fontSize: 12 }}>
                       <option value="grant_aims">Grant — Specific Aims</option>
                       <option value="related_work">Paper — Related Work</option>
                       <option value="prereg">Preregistration</option>
                     </select>
                     <button className="btn btn-primary" disabled={busy}
                             onClick={() => run("draft", () => api.draft(pid, draftFormat))}>
                       {busy === "draft" ? "Drafting…" : "Draft"}
                     </button>
                   </div>
                 )}>
            {!artifacts.draft_output ? (
              <Empty>Map the gaps first, then turn this project into a fundable document — a Specific Aims page, a Related Work section, or a preregistration, grounded in your corpus.</Empty>
            ) : (
              <DraftView data={artifacts.draft_output} />
            )}
          </Panel>
        </div>
      </main>
    </>
  );
}

/* ---------- small building blocks ---------- */
function Panel({ step, title, cost, action, wide, children }) {
  return (
    <section className="card" style={{ gridColumn: (wide || title === "Discover") ? "1 / -1" : "auto" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 12 }}>
          <span className="mono" style={{ fontSize: 12, color: "var(--teal)" }}>{step}</span>
          <h3 style={{ fontSize: 19 }}>{title}</h3>
          {cost != null && (
            <span className="mono" style={{ fontSize: 11, color: "var(--ink-faint)" }}>{cost} cr</span>
          )}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function Empty({ children }) {
  return (
    <div style={{ padding: "26px 4px", textAlign: "center" }}>
      <span className="dim" style={{ fontSize: 14 }}>{children}</span>
    </div>
  );
}

function ExperimentView({ data }) {
  const d = data.design || {};
  const Row = ({ label, value }) => (
    <div style={{ display: "flex", gap: 10, fontSize: 13.5, marginBottom: 6 }}>
      <span className="mono" style={{ color: "var(--ink-faint)", minWidth: 118 }}>{label}</span>
      <span className="dim">{Array.isArray(value) ? value.join(", ") : value}</span>
    </div>
  );
  return (
    <div>
      <div style={{ fontSize: 14.5, marginBottom: 14, color: "var(--amber)" }}>{data.hypothesis}</div>
      <Row label="type" value={d.type} />
      <Row label="independent" value={d.independent_vars} />
      <Row label="dependent" value={d.dependent_vars} />
      <Row label="controls" value={d.controls} />
      <Row label="sample size" value={d.sample_size} />
      <Row label="confounds" value={d.confounds_addressed} />
      <div className="mono" style={{ fontSize: 12, color: "var(--ink-dim)", margin: "14px 0 8px" }}>
        CONDITIONS
      </div>
      <div style={{ display: "grid", gap: 6 }}>
        {(d.conditions || []).map((c, i) => (
          <div key={i} style={{ fontSize: 13.5, padding: "7px 11px", background: "var(--bg-inset)",
               border: "1px solid var(--line)", borderRadius: 8 }}>
            <b>{c.name}</b> <span className="dim">— {c.note}</span>
          </div>
        ))}
      </div>
      <div className="mono" style={{ fontSize: 12, color: "var(--ink-dim)", margin: "14px 0 8px" }}>
        PROTOCOL
      </div>
      <ol style={{ margin: 0, paddingLeft: 18, fontSize: 13.5, color: "var(--ink-dim)" }}>
        {(data.protocol || []).map((s, i) => <li key={i} style={{ marginBottom: 4 }}>{s}</li>)}
      </ol>
      {data.estimated_cost && (
        <div className="mono" style={{ fontSize: 12, color: "var(--teal)", marginTop: 12 }}>
          est. {data.estimated_cost}
        </div>
      )}
    </div>
  );
}

function ExplainView({ data }) {
  return (
    <div>
      <h3 style={{ fontSize: 18, marginBottom: 10, color: "var(--teal)" }}>{data.headline}</h3>
      <p style={{ fontSize: 15, marginBottom: 16 }}>{data.plain}</p>
      <div className="mono" style={{ fontSize: 12, color: "var(--ink-dim)", marginBottom: 8 }}>SO WHAT</div>
      <ul style={{ margin: "0 0 16px", paddingLeft: 18, fontSize: 14 }}>
        {(data.so_what || []).map((s, i) => <li key={i} style={{ marginBottom: 4 }}>{s}</li>)}
      </ul>
      <div className="mono" style={{ fontSize: 12, color: "var(--ink-dim)", marginBottom: 8 }}>NEXT STEPS</div>
      <ul style={{ margin: "0 0 16px", paddingLeft: 18, fontSize: 14 }}>
        {(data.next_steps || []).map((s, i) => <li key={i} style={{ marginBottom: 4 }}>{s}</li>)}
      </ul>
      <span className="pill">confidence: {data.confidence}</span>
    </div>
  );
}

function draftToMarkdown(d) {
  const cites = (d.citations || [])
    .map((c) => `${c.key} ${c.authors ? c.authors + ". " : ""}${c.title}${c.year ? " (" + c.year + ")" : ""}. ${c.source || ""}`)
    .join("\n");
  return `# ${d.title}\n\n` +
    (d.sections || []).map((s) => `## ${s.heading}\n\n${s.body}`).join("\n\n") +
    (cites ? `\n\n## References\n\n${cites}` : "") +
    (d.notes ? `\n\n---\n*${d.notes}*` : "");
}

function DraftView({ data }) {
  const [copied, setCopied] = useState(false);
  const md = draftToMarkdown(data);
  const copy = async () => {
    try { await navigator.clipboard.writeText(md); setCopied(true); setTimeout(() => setCopied(false), 1600); }
    catch { /* clipboard unavailable */ }
  };
  const download = () => {
    const blob = new Blob([md], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = (data.title || "draft").toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 60) + ".md";
    a.click(); URL.revokeObjectURL(url);
  };
  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
        <div>
          <div style={{ fontFamily: "var(--font-display)", fontSize: 18 }}>{data.title}</div>
          <div className="mono dim" style={{ fontSize: 11, marginTop: 3 }}>
            {data.word_count} words · {(data.citations || []).length} sources cited
          </div>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button className="btn btn-ghost" onClick={copy}>{copied ? "Copied ✓" : "Copy markdown"}</button>
          <button className="btn btn-ghost" onClick={download}>Download .md</button>
        </div>
      </div>
      {(data.sections || []).map((s, i) => (
        <div key={i} style={{ marginBottom: 16 }}>
          <div style={{ fontFamily: "var(--font-display)", fontSize: 14, color: "var(--teal)", marginBottom: 5 }}>
            {s.heading}
          </div>
          <p style={{ fontSize: 13.5, lineHeight: 1.65, color: "var(--ink)" }}>{s.body}</p>
        </div>
      ))}
      {(data.citations || []).length > 0 && (
        <div style={{ borderTop: "1px solid var(--line)", paddingTop: 12, marginTop: 6 }}>
          <div className="mono dim" style={{ fontSize: 11, marginBottom: 8 }}>REFERENCES</div>
          {data.citations.map((c) => (
            <div key={c.key} className="dim" style={{ fontSize: 12, marginBottom: 4 }}>
              <span className="mono" style={{ color: "var(--ink-faint)" }}>{c.key}</span>{" "}
              {c.authors ? c.authors + ". " : ""}{c.title}{c.year ? ` (${c.year})` : ""}
            </div>
          ))}
        </div>
      )}
      {data.notes && (
        <div className="mono" style={{ fontSize: 11, color: "var(--amber)", marginTop: 12 }}>
          {data.notes}
        </div>
      )}
    </div>
  );
}
