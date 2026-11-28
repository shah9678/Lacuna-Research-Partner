import { useEffect, useMemo, useState } from "react";
import { useParams, Link } from "react-router-dom";
import Nav from "../components/Nav";
import GapMap from "../components/viz/GapMap";
import SimChart from "../components/viz/SimChart";
import { FALLBACK_SOURCES, SourceTag, colorFor, nameFor } from "../components/sources";
import { api } from "../api/client";
import { useAuth } from "../store/AuthContext";

const STEPS = [
  { k: "Discover", id: "discover", c: "#6FB7FF" },
  { k: "Ingest", id: "discover", c: "#8B7CFF" },
  { k: "Map gaps", id: "gaps", c: "#F5B642" },
  { k: "Hypothesize", id: "hyp", c: "#FF7EA8" },
  { k: "Design", id: "design", c: "#35E0C4" },
  { k: "Simulate", id: "sim", c: "#5BE49B" },
  { k: "Explain", id: "explain", c: "#FFD06B" },
  { k: "Draft", id: "draft", c: "#B3A9FF" },
];

export default function Workspace() {
  const { id } = useParams();
  const pid = Number(id);
  const { setCredits } = useAuth();

  const [project, setProject] = useState(null);
  const [loadErr, setLoadErr] = useState("");
  const [costs, setCosts] = useState({});
  const [err, setErr] = useState("");

  // discovery
  const [sources, setSources] = useState(FALLBACK_SOURCES);
  const [activeSources, setActiveSources] = useState(null); // null = all enabled
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [stats, setStats] = useState([]);
  const [offline, setOffline] = useState(false);
  const [selected, setSelected] = useState({});
  const [busy, setBusy] = useState("");

  const [chosenHyp, setChosenHyp] = useState(null);
  const [draftFormat, setDraftFormat] = useState("grant_aims");

  const load = () => api.getProject(pid).then(setProject).catch((e) => setLoadErr(e.message || "Couldn't load project."));
  useEffect(() => {
    load();
    api.pricing().then((p) => {
      const m = {};
      p.actions.forEach((a) => (m[a.key] = a.credits));
      setCosts(m);
    }).catch(() => {});
    api.sources().then((s) => Array.isArray(s) && s.length && setSources(s)).catch(() => {});
  }, [pid]);

  useEffect(() => {
    if (project && !query) setQuery(project.title);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project?.id]);

  const enabled = sources.filter((s) => s.enabled !== false);
  const isOn = (sid) => (activeSources ? activeSources.includes(sid) : enabled.some((s) => s.id === sid));
  const toggleSource = (sid) => {
    const cur = activeSources || enabled.map((s) => s.id);
    const next = cur.includes(sid) ? cur.filter((x) => x !== sid) : [...cur, sid];
    setActiveSources(next.length ? next : cur);
  };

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
      const res = await api.search(query, false, activeSources, 16);
      setResults(res.papers || []);
      setStats(res.source_stats || []);
      setOffline(!!res.offline);
      setSelected({});
      return res;
    });

  const selectedList = useMemo(() => results.filter((_, i) => selected[i]), [results, selected]);
  const allSelected = results.length > 0 && selectedList.length === results.length;

  const doIngest = () =>
    run("ingest", async () => {
      const res = await api.ingest(pid, selectedList);
      setSelected({});
      setResults([]);
      setStats([]);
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
    Draft: !!artifacts.draft_output,
  };
  const doneCount = Object.values(stepDone).filter(Boolean).length;
  const nextStep = STEPS.find((s) => !stepDone[s.k]);

  const corpusBySource = useMemo(() => {
    const m = {};
    papers.forEach((p) => (m[p.source] = (m[p.source] || 0) + 1));
    return Object.entries(m).sort((a, b) => b[1] - a[1]);
  }, [papers]);

  if (loadErr) {
    return (<><Nav /><main className="container" style={{ padding: 60, textAlign: "center" }}>
      <h2 style={{ marginBottom: 12 }}>We couldn't open this project.</h2>
      <p className="dim">{loadErr}</p>
      <Link to="/app" className="btn btn-ghost" style={{ marginTop: 12 }}>← Back to projects</Link>
    </main></>);
  }
  if (!project) {
    return (<><Nav /><main className="container" style={{ padding: "40px 28px" }}>
      <div className="skeleton" style={{ height: 46, width: "50%", marginBottom: 16 }} />
      <div className="skeleton" style={{ height: 20, width: "70%", marginBottom: 32 }} />
      <div className="skeleton" style={{ height: 280 }} />
    </main></>);
  }

  return (
    <>
      <Nav />
      <main className="container" style={{ padding: "28px 28px 110px" }}>
        {/* ---------- header ---------- */}
        <div className="mono faint fade-up" style={{ fontSize: 12, marginBottom: 14 }}>
          <Link to="/app" className="dim">Projects</Link> <span style={{ margin: "0 6px" }}>/</span> #{String(project.id).padStart(3, "0")}
        </div>
        <section className="between wrap fade-up" style={{ alignItems: "flex-start", gap: 28, marginBottom: 26 }}>
          <div style={{ flex: "1 1 520px" }}>
            <h1 style={{ fontSize: "clamp(30px, 3.8vw, 44px)", marginBottom: 10 }}>{project.title}</h1>
            {project.question && <p className="dim" style={{ fontSize: 17, maxWidth: 780, margin: 0 }}>
              <span className="serif" style={{ color: "var(--amber)", fontSize: 20 }}>Q.</span> {project.question}
            </p>}
          </div>
          <div className="card row" style={{ padding: "14px 18px", gap: 16 }}>
            <ProgressRing value={doneCount / STEPS.length} />
            <div>
              <div style={{ fontFamily: "var(--font-display)", fontSize: 20, fontWeight: 600 }}>{doneCount}/8 steps</div>
              <div className="mono faint" style={{ fontSize: 11.5 }}>
                {nextStep ? <>next: <a href={`#${nextStep.id}`} style={{ color: nextStep.c }}>{nextStep.k}</a></> : "loop complete ✓"}
              </div>
              <div className="mono faint" style={{ fontSize: 11.5 }}>{papers.length} papers in corpus</div>
            </div>
          </div>
        </section>

        {/* ---------- step rail ---------- */}
        <nav aria-label="Research steps" className="glass" style={{
          position: "sticky", top: 70, zIndex: 20, padding: 6, borderRadius: 999,
          display: "flex", gap: 4, overflowX: "auto", marginBottom: 22,
        }}>
          {STEPS.map((s, i) => {
            const done = stepDone[s.k];
            return (
              <a key={s.k} href={`#${s.id}`} className="mono" style={{
                fontSize: 12, padding: "7px 13px", borderRadius: 999, whiteSpace: "nowrap", flex: "1 0 auto", textAlign: "center",
                color: done ? s.c : "var(--ink-faint)",
                background: done ? `${s.c}14` : "transparent",
                border: `1px solid ${done ? `${s.c}44` : "transparent"}`,
              }}>
                {done ? "✓" : String(i + 1).padStart(2, "0")} {s.k}
              </a>
            );
          })}
        </nav>

        {err && (
          <div role="alert" className="card between" style={{ borderColor: "rgba(255,107,107,.4)", color: "var(--danger)", fontSize: 14, marginBottom: 18, padding: "12px 16px" }}>
            <span>{err}{/credit/i.test(err) && <> — <Link to="/billing" className="teal">top up credits</Link></>}</span>
            <button onClick={() => setErr("")} className="btn btn-sm btn-ghost" aria-label="Dismiss">✕</button>
          </div>
        )}

        <div className="split-2" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 22 }}>
          {/* ---- Discover ---- */}
          <Panel id="discover" step="01" title="Discover & ingest" color="#6FB7FF" cost={costs.web_search} wide>
            <div className="row" style={{ gap: 10, marginBottom: 14 }}>
              <div style={{ position: "relative", flex: 1 }}>
                <span aria-hidden="true" style={{ position: "absolute", left: 15, top: "50%", transform: "translateY(-50%)", color: "var(--ink-faint)" }}>⌕</span>
                <input value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search the literature"
                       placeholder="e.g. robust training under distribution shift" style={{ paddingLeft: 38, fontSize: 16 }}
                       onKeyDown={(e) => e.key === "Enter" && query && !busy && doSearch()} />
              </div>
              <button className="btn btn-primary" disabled={!query || !!busy} onClick={doSearch}>
                {busy === "search" ? <><span className="spinner" /> Searching</> : <>Search {enabled.length > 1 ? `${(activeSources || enabled).length} sources` : ""}</>}
              </button>
            </div>

            <div className="row wrap" style={{ gap: 7, marginBottom: 18 }}>
              <span className="mono faint" style={{ fontSize: 11, marginRight: 4 }}>SOURCES</span>
              {sources.map((s) => {
                const on = s.enabled !== false && isOn(s.id);
                const c = colorFor(s.id);
                return (
                  <button key={s.id} disabled={s.enabled === false} onClick={() => toggleSource(s.id)}
                          title={s.enabled === false ? `${s.name} needs an API key (set it in backend/.env)` : s.description}
                          aria-pressed={on}
                          style={{
                            font: "inherit", fontFamily: "var(--font-mono)", fontSize: 12, cursor: s.enabled === false ? "not-allowed" : "pointer",
                            padding: "5px 11px", borderRadius: 999, display: "inline-flex", alignItems: "center", gap: 7,
                            color: on ? c : "var(--ink-faint)", background: on ? `${c}14` : "transparent",
                            border: `1px solid ${on ? `${c}55` : "var(--line)"}`, opacity: s.enabled === false ? 0.45 : 1,
                          }}>
                    <span style={{ width: 7, height: 7, borderRadius: 7, background: on ? c : "var(--ink-faint)" }} />
                    {s.name}{s.enabled === false && " · key"}
                  </button>
                );
              })}
            </div>

            {busy === "search" && (
              <div style={{ display: "grid", gap: 8 }}>
                {[0, 1, 2].map((i) => <div key={i} className="skeleton" style={{ height: 74 }} />)}
              </div>
            )}

            {stats.length > 0 && busy !== "search" && (
              <div className="row wrap" style={{ gap: 8, marginBottom: 14 }}>
                {stats.map((st) => (
                  <span key={st.id} className="mono" title={st.ok ? `${st.ms} ms` : "failed or rate-limited"} style={{
                    fontSize: 11, padding: "3px 9px", borderRadius: 6,
                    border: `1px solid ${st.ok ? "var(--line)" : "rgba(255,107,107,.35)"}`,
                    color: st.ok ? "var(--ink-dim)" : "var(--danger)",
                  }}>
                    <span style={{ color: colorFor(st.id) }}>●</span> {nameFor(st.id, sources)} {st.ok ? `· ${st.count} · ${(st.ms / 1000).toFixed(1)}s` : "· unavailable"}
                  </span>
                ))}
                {offline && <span className="tag tag-amber">offline sample — no network</span>}
              </div>
            )}

            {results.length > 0 && busy !== "search" && (
              <>
                <div className="between" style={{ marginBottom: 10 }}>
                  <span className="mono dim" style={{ fontSize: 12 }}>{results.length} papers · merged & de-duplicated</span>
                  <button className="btn btn-sm btn-ghost" onClick={() =>
                    setSelected(allSelected ? {} : Object.fromEntries(results.map((_, i) => [i, true])))}>
                    {allSelected ? "Clear" : "Select all"}
                  </button>
                </div>
                <div style={{ display: "grid", gap: 8, maxHeight: 520, overflow: "auto", paddingRight: 4 }}>
                  {results.map((p, i) => (
                    <ResultCard key={p.external_id || i} p={p} sources={sources} on={!!selected[i]}
                                toggle={() => setSelected((s) => ({ ...s, [i]: !s[i] }))} />
                  ))}
                </div>
                <div className="between wrap" style={{ marginTop: 14, gap: 12 }}>
                  <span className="mono faint" style={{ fontSize: 12 }}>{selectedList.length} selected · {costs.paper_ingest || 2} cr per paper</span>
                  <button className="btn btn-amber" disabled={selectedList.length === 0 || !!busy} onClick={doIngest}>
                    {busy === "ingest" ? <><span className="spinner" /> Ingesting…</> :
                      `Ingest ${selectedList.length} paper${selectedList.length === 1 ? "" : "s"} · ${(costs.paper_ingest || 2) * selectedList.length} cr`}
                  </button>
                </div>
              </>
            )}

            {papers.length > 0 && (
              <div style={{ marginTop: results.length ? 26 : 4, borderTop: results.length ? "1px solid var(--line)" : 0, paddingTop: results.length ? 20 : 0 }}>
                <div className="between wrap" style={{ marginBottom: 12, gap: 10 }}>
                  <span className="mono dim" style={{ fontSize: 12 }}>CORPUS · {papers.length} papers</span>
                  <div style={{ display: "flex", height: 6, width: 220, borderRadius: 6, overflow: "hidden", background: "rgba(255,255,255,.05)" }}>
                    {corpusBySource.map(([sid, n]) => (
                      <span key={sid} title={`${nameFor(sid, sources)}: ${n}`} style={{ width: `${(n / papers.length) * 100}%`, background: colorFor(sid) }} />
                    ))}
                  </div>
                </div>
                <div className="grid-2" style={{ gap: 8 }}>
                  {papers.map((p) => (
                    <a key={p.id} href={p.url || undefined} target="_blank" rel="noreferrer"
                       style={{ fontSize: 13.5, padding: "10px 12px", border: "1px solid var(--line)", borderRadius: 10, display: "flex", gap: 10, alignItems: "flex-start", background: "rgba(6,9,18,.4)" }}>
                      <span style={{ width: 3, alignSelf: "stretch", borderRadius: 3, background: colorFor(p.source), flex: "none" }} />
                      <span>
                        {p.title}
                        <span className="mono faint" style={{ display: "block", fontSize: 11, marginTop: 3 }}>
                          {nameFor(p.source, sources)} · {p.year || "n.d."}
                        </span>
                      </span>
                    </a>
                  ))}
                </div>
              </div>
            )}

            {!papers.length && !results.length && busy !== "search" && (
              <Empty icon="⌕">Search across open sources, pick the papers that bear on your question, and ingest them into your corpus.</Empty>
            )}
          </Panel>

          {/* ---- Gap map ---- */}
          <Panel id="gaps" step="03" title="Map the gaps" color="#F5B642" cost={costs.gap_analysis} wide
                 action={papers.length > 0 && (
                   <button className="btn btn-ghost btn-sm" onClick={() => run("gaps", () => api.gaps(pid))} disabled={!!busy}>
                     {busy === "gaps" ? <><span className="spinner" /> Mapping…</> : artifacts.gap_analysis ? "Re-map" : "Map gaps"}
                   </button>
                 )}>
            {!artifacts.gap_analysis ? (
              <Empty icon="◌">{papers.length ? "Your corpus is ready. Map the whitespace between the papers." : "Ingest papers, then map the whitespace between them."}</Empty>
            ) : (
              <div className="split-2" style={{ display: "grid", gridTemplateColumns: "1.3fr 1fr", gap: 24, alignItems: "start" }}>
                <GapMap data={artifacts.gap_analysis} />
                <div>
                  {artifacts.gap_analysis.summary && <p className="dim" style={{ fontSize: 15 }}>{artifacts.gap_analysis.summary}</p>}
                  <div style={{ display: "grid", gap: 10 }}>
                    {(artifacts.gap_analysis.gaps || []).map((g, i) => (
                      <div key={i} className="card" style={{ padding: 14, borderColor: "rgba(245,182,66,.25)", background: "rgba(245,182,66,.04)" }}>
                        <div className="between" style={{ marginBottom: 6 }}>
                          <span className="mono amber" style={{ fontSize: 11 }}>GAP {String.fromCharCode(65 + i)}</span>
                          <span className="mono amber" style={{ fontSize: 11 }}>{Math.round((g.confidence || 0) * 100)}%</span>
                        </div>
                        <div style={{ fontSize: 15, fontWeight: 500, marginBottom: 4 }}>{g.title}</div>
                        <div className="dim" style={{ fontSize: 13.5 }}>{g.why}</div>
                        <div style={{ height: 3, borderRadius: 3, background: "rgba(255,255,255,.06)", marginTop: 10 }}>
                          <div style={{ width: `${(g.confidence || 0) * 100}%`, height: "100%", borderRadius: 3, background: "var(--amber)" }} />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </Panel>

          {/* ---- Hypotheses ---- */}
          <Panel id="hyp" step="04" title="Hypothesize" color="#FF7EA8" cost={costs.hypothesis_gen}
                 action={artifacts.gap_analysis && (
                   <button className="btn btn-ghost btn-sm" disabled={!!busy} onClick={() => run("hyp", () => api.hypotheses(pid))}>
                     {busy === "hyp" ? <><span className="spinner" /> Thinking…</> : artifacts.hypothesis_gen ? "Regenerate" : "Generate"}
                   </button>
                 )}>
            {!artifacts.hypothesis_gen ? (
              <Empty icon="H₁">Map gaps first — each gap becomes a testable claim.</Empty>
            ) : (
              <div style={{ display: "grid", gap: 12 }}>
                {artifacts.hypothesis_gen.hypotheses.map((h, i) => {
                  const active = chosenHyp === h.statement;
                  return (
                    <div key={i} className="card" style={{ padding: 16, borderColor: active ? "#FF7EA8" : "var(--line)", background: active ? "rgba(255,126,168,.06)" : undefined }}>
                      <div className="row" style={{ alignItems: "flex-start", gap: 10, marginBottom: 6 }}>
                        <span className="serif" style={{ color: "#FF7EA8", fontSize: 20, lineHeight: 1 }}>H{i + 1}</span>
                        <span style={{ fontSize: 15 }}>{h.statement}</span>
                      </div>
                      <div className="dim" style={{ fontSize: 13.5, marginBottom: 10 }}>{h.rationale}</div>
                      <div className="between wrap" style={{ gap: 8 }}>
                        <span className="row" style={{ gap: 6 }}>
                          <span className="tag">testability: {h.testability}</span>
                          <span className="tag tag-violet">novelty {Math.round((h.novelty || 0) * 100)}%</span>
                        </span>
                        <button className={"btn btn-sm " + (active ? "btn-primary" : "btn-ghost")} onClick={() => setChosenHyp(h.statement)}>
                          {active ? "✓ selected" : "Design experiment →"}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Panel>

          {/* ---- Experiment ---- */}
          <Panel id="design" step="05" title="Design the experiment" color="#35E0C4" cost={costs.experiment_design}
                 action={chosenHyp && (
                   <button className="btn btn-ghost btn-sm" disabled={!!busy} onClick={() => run("exp", () => api.experiment(pid, chosenHyp))}>
                     {busy === "exp" ? <><span className="spinner" /> Designing…</> : "Design"}
                   </button>
                 )}>
            {!artifacts.experiment_design ? (
              <Empty icon="▦">{artifacts.hypothesis_gen ? "Pick a hypothesis on the left, then design a controlled test for it." : "Pick a hypothesis, then get a controlled design for it."}</Empty>
            ) : (
              <ExperimentView data={artifacts.experiment_design} />
            )}
          </Panel>

          {/* ---- Simulate ---- */}
          <Panel id="sim" step="06" title="Simulate" color="#5BE49B" cost={costs.simulation_run}
                 action={artifacts.experiment_design && (
                   <button className="btn btn-ghost btn-sm" disabled={!!busy} onClick={() => run("sim", () => api.simulate(pid, artifacts.experiment_design))}>
                     {busy === "sim" ? <><span className="spinner" /> Running…</> : artifacts.simulation_run ? "Re-run" : "Run simulation"}
                   </button>
                 )}>
            {!artifacts.simulation_run ? (
              <Empty icon="∿">Design an experiment, then simulate its dynamics before committing.</Empty>
            ) : (
              <>
                <SimChart data={artifacts.simulation_run} />
                <div style={{
                  marginTop: 14, padding: "12px 14px", borderRadius: 12, fontSize: 14.5,
                  background: artifacts.simulation_run.supports_hypothesis ? "rgba(91,228,155,.08)" : "rgba(245,182,66,.08)",
                  border: `1px solid ${artifacts.simulation_run.supports_hypothesis ? "rgba(91,228,155,.3)" : "rgba(245,182,66,.3)"}`,
                }}>
                  <span className="mono" style={{ fontSize: 11, display: "block", marginBottom: 4, color: artifacts.simulation_run.supports_hypothesis ? "var(--ok)" : "var(--amber)" }}>
                    {artifacts.simulation_run.supports_hypothesis ? "SUPPORTS HYPOTHESIS" : "DOES NOT CLEARLY SUPPORT"}
                  </span>
                  {artifacts.simulation_run.finding}
                </div>
                <div className="mono faint" style={{ fontSize: 11.5, marginTop: 8 }}>{artifacts.simulation_run.caveat}</div>
              </>
            )}
          </Panel>

          {/* ---- Explain ---- */}
          <Panel id="explain" step="07" title="Explain the findings" color="#FFD06B" cost={costs.explain_findings}
                 action={Object.keys(artifacts).length > 0 && (
                   <button className="btn btn-primary btn-sm" disabled={!!busy} onClick={() => run("explain", () => api.explain(pid))}>
                     {busy === "explain" ? <><span className="spinner" /> Synthesizing…</> : "Explain"}
                   </button>
                 )}>
            {!artifacts.explain_findings ? (
              <Empty icon="❝">When you've run some steps, get the honest plain-language synthesis.</Empty>
            ) : (
              <ExplainView data={artifacts.explain_findings} />
            )}
          </Panel>

          {/* ---- Draft (Output Mode) ---- */}
          <Panel id="draft" step="08" title="Draft a document" color="#B3A9FF" cost={costs.draft_output}
                 action={artifacts.gap_analysis && (
                   <div className="row" style={{ gap: 8 }}>
                     <select value={draftFormat} onChange={(e) => setDraftFormat(e.target.value)} aria-label="Document format"
                             style={{ width: "auto", padding: "7px 10px", fontFamily: "var(--font-mono)", fontSize: 12, borderRadius: 999 }}>
                       <option value="grant_aims">Grant — Specific Aims</option>
                       <option value="related_work">Paper — Related Work</option>
                       <option value="prereg">Preregistration</option>
                     </select>
                     <button className="btn btn-primary btn-sm" disabled={!!busy} onClick={() => run("draft", () => api.draft(pid, draftFormat))}>
                       {busy === "draft" ? <><span className="spinner" /> Drafting…</> : "Draft"}
                     </button>
                   </div>
                 )}>
            {!artifacts.draft_output ? (
              <Empty icon="✎">Map the gaps first, then turn this project into a fundable document — a Specific Aims page, a Related Work section, or a preregistration, grounded in your corpus.</Empty>
            ) : (
              <DraftView data={artifacts.draft_output} />
            )}
          </Panel>
        </div>
      </main>
    </>
  );
}

/* ---------- building blocks ---------- */
function Panel({ id, step, title, color, cost, action, wide, children }) {
  return (
    <section id={id} className="card fade-up" style={{ gridColumn: wide ? "1 / -1" : "auto", scrollMarginTop: 130, padding: 0, overflow: "hidden" }}>
      <div className="between wrap" style={{ padding: "16px 22px", borderBottom: "1px solid var(--line)", gap: 12, background: `linear-gradient(90deg, ${color}0d, transparent 60%)` }}>
        <div className="row" style={{ gap: 12 }}>
          <span className="mono" style={{ fontSize: 12, color, border: `1px solid ${color}55`, borderRadius: 8, padding: "2px 7px" }}>{step}</span>
          <h3 style={{ fontSize: 19 }}>{title}</h3>
          {cost != null && <span className="mono faint" style={{ fontSize: 11 }}>{cost} cr</span>}
        </div>
        {action}
      </div>
      <div style={{ padding: 22 }}>{children}</div>
    </section>
  );
}

function Empty({ icon, children }) {
  return (
    <div style={{ padding: "30px 10px", textAlign: "center" }}>
      {icon && <div className="serif" style={{ fontSize: 30, color: "var(--ink-faint)", marginBottom: 8 }}>{icon}</div>}
      <span className="dim" style={{ fontSize: 14.5, maxWidth: 440, display: "inline-block" }}>{children}</span>
    </div>
  );
}

function ProgressRing({ value }) {
  const r = 20, c = 2 * Math.PI * r;
  return (
    <svg width="52" height="52" viewBox="0 0 52 52" aria-hidden="true">
      <circle cx="26" cy="26" r={r} fill="none" stroke="rgba(150,175,230,.15)" strokeWidth="4" />
      <circle cx="26" cy="26" r={r} fill="none" stroke="url(#pr-g)" strokeWidth="4" strokeLinecap="round"
              strokeDasharray={`${c * value} ${c}`} transform="rotate(-90 26 26)" style={{ transition: "stroke-dasharray .6s var(--ease)" }} />
      <defs><linearGradient id="pr-g"><stop offset="0" stopColor="#35E0C4" /><stop offset="1" stopColor="#F5B642" /></linearGradient></defs>
      <text x="26" y="30" textAnchor="middle" style={{ fontFamily: "var(--font-mono)", fontSize: 11, fill: "#EEF2FF" }}>{Math.round(value * 100)}%</text>
    </svg>
  );
}

function ResultCard({ p, sources, on, toggle }) {
  const [open, setOpen] = useState(false);
  const srcs = p.sources?.length ? p.sources : [p.source];
  return (
    <div style={{
      display: "flex", gap: 12, alignItems: "flex-start", padding: "13px 14px",
      border: `1px solid ${on ? "rgba(53,224,196,.45)" : "var(--line)"}`, borderRadius: 12,
      background: on ? "rgba(53,224,196,.05)" : "rgba(6,9,18,.45)", transition: "border-color .15s, background .15s",
    }}>
      <input type="checkbox" checked={on} onChange={toggle} aria-label={`Select ${p.title}`} style={{ marginTop: 4, width: 16, height: 16, flex: "none" }} />
      <div style={{ minWidth: 0, flex: 1 }}>
        <div onClick={toggle} style={{ fontSize: 15, fontWeight: 500, cursor: "pointer", lineHeight: 1.4 }}>{p.title}</div>
        <div className="mono faint" style={{ fontSize: 11.5, marginTop: 4 }}>
          {p.year || "n.d."}{p.venue ? ` · ${p.venue}` : ""}{p.authors ? ` · ${p.authors.slice(0, 80)}` : ""}
        </div>
        <div className="row wrap" style={{ gap: 6, marginTop: 9 }}>
          {srcs.map((s) => <SourceTag key={s} id={s} list={sources} />)}
          {p.citations > 0 && <span className="tag tag-muted">★ {p.citations.toLocaleString()} citations</span>}
          {p.open_access && <span className="tag" style={{ color: "var(--ok)", borderColor: "rgba(91,228,155,.3)", background: "rgba(91,228,155,.07)" }}>open access</span>}
          {srcs.length > 1 && <span className="tag tag-violet">confirmed by {srcs.length}</span>}
        </div>
        {p.abstract && (
          <div style={{ marginTop: 8 }}>
            <p className="dim" style={{ fontSize: 13.5, margin: 0, ...(open ? {} : { display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }) }}>{p.abstract}</p>
            <div className="row" style={{ gap: 14, marginTop: 6 }}>
              <button onClick={() => setOpen((o) => !o)} className="mono teal" style={{ background: "none", border: 0, padding: 0, cursor: "pointer", fontSize: 11.5 }}>
                {open ? "less ↑" : "abstract ↓"}
              </button>
              {p.url && <a href={p.url} target="_blank" rel="noreferrer" className="mono dim" style={{ fontSize: 11.5 }}>open ↗</a>}
              {p.pdf_url && <a href={p.pdf_url} target="_blank" rel="noreferrer" className="mono dim" style={{ fontSize: 11.5 }}>pdf ↗</a>}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function ExperimentView({ data }) {
  const d = data.design || {};
  const Row = ({ label, value }) => value ? (
    <div className="split-2" style={{ display: "grid", gridTemplateColumns: "120px 1fr", gap: 10, fontSize: 14, padding: "7px 0", borderBottom: "1px solid var(--line-soft)" }}>
      <span className="mono faint" style={{ fontSize: 12 }}>{label}</span>
      <span className="dim">{Array.isArray(value) ? value.join(", ") : value}</span>
    </div>
  ) : null;
  return (
    <div>
      <div className="card" style={{ padding: "12px 14px", marginBottom: 14, background: "rgba(255,126,168,.05)", borderColor: "rgba(255,126,168,.25)", fontSize: 14.5 }}>
        <span className="mono" style={{ fontSize: 11, color: "#FF7EA8", display: "block", marginBottom: 3 }}>TESTING</span>
        {data.hypothesis}
      </div>
      <Row label="type" value={d.type} />
      <Row label="independent" value={d.independent_vars} />
      <Row label="dependent" value={d.dependent_vars} />
      <Row label="controls" value={d.controls} />
      <Row label="sample size" value={d.sample_size} />
      <Row label="confounds" value={d.confounds_addressed} />
      {(d.conditions || []).length > 0 && <>
        <div className="mono faint" style={{ fontSize: 11, letterSpacing: ".12em", margin: "16px 0 8px" }}>CONDITIONS</div>
        <div style={{ display: "grid", gap: 6 }}>
          {d.conditions.map((c, i) => (
            <div key={i} style={{ fontSize: 13.5, padding: "8px 12px", background: "rgba(6,9,18,.5)", border: "1px solid var(--line)", borderRadius: 10 }}>
              <b style={{ fontWeight: 600 }}>{c.name}</b> <span className="dim">— {c.note}</span>
            </div>
          ))}
        </div>
      </>}
      {(data.protocol || []).length > 0 && <>
        <div className="mono faint" style={{ fontSize: 11, letterSpacing: ".12em", margin: "16px 0 8px" }}>PROTOCOL</div>
        <ol style={{ margin: 0, paddingLeft: 20, fontSize: 14, color: "var(--ink-dim)" }}>
          {data.protocol.map((s, i) => <li key={i} style={{ marginBottom: 5 }}>{s}</li>)}
        </ol>
      </>}
      {data.estimated_cost && <div className="tag" style={{ marginTop: 14 }}>est. {data.estimated_cost}</div>}
    </div>
  );
}

function ExplainView({ data }) {
  return (
    <div>
      <h3 className="serif" style={{ fontSize: 26, marginBottom: 12, color: "var(--ink)", fontWeight: 400 }}>{data.headline}</h3>
      <p style={{ fontSize: 15, marginBottom: 18 }}>{data.plain}</p>
      <div className="grid-2" style={{ gap: 16 }}>
        <div>
          <div className="mono faint" style={{ fontSize: 11, letterSpacing: ".12em", marginBottom: 8 }}>SO WHAT</div>
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 14 }}>{(data.so_what || []).map((s, i) => <li key={i} style={{ marginBottom: 5 }}>{s}</li>)}</ul>
        </div>
        <div>
          <div className="mono faint" style={{ fontSize: 11, letterSpacing: ".12em", marginBottom: 8 }}>NEXT STEPS</div>
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 14 }}>{(data.next_steps || []).map((s, i) => <li key={i} style={{ marginBottom: 5 }}>{s}</li>)}</ul>
        </div>
      </div>
      <span className="pill" style={{ marginTop: 16 }}><span className="dot dot-amber" /> confidence: {data.confidence}</span>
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
      <div className="between wrap" style={{ marginBottom: 14, gap: 10 }}>
        <span className="mono faint" style={{ fontSize: 11.5 }}>{data.word_count} words · {(data.citations || []).length} sources cited</span>
        <div className="row" style={{ gap: 8 }}>
          <button className="btn btn-ghost btn-sm" onClick={copy}>{copied ? "Copied ✓" : "Copy markdown"}</button>
          <button className="btn btn-ghost btn-sm" onClick={download}>Download .md</button>
        </div>
      </div>
      <div style={{ background: "#F7F5EE", color: "#151A2B", borderRadius: 14, padding: "26px 26px 20px", maxHeight: 520, overflow: "auto" }}>
        <h3 style={{ fontFamily: "var(--font-serif)", fontWeight: 400, fontSize: 26, marginBottom: 16 }}>{data.title}</h3>
        {(data.sections || []).map((s, i) => (
          <div key={i} style={{ marginBottom: 14 }}>
            <div style={{ fontFamily: "var(--font-display)", fontWeight: 600, fontSize: 14, color: "#0E6E62", marginBottom: 4 }}>{s.heading}</div>
            <p style={{ fontSize: 14, lineHeight: 1.7, color: "#2A3150", margin: 0 }}>{s.body}</p>
          </div>
        ))}
        {(data.citations || []).length > 0 && (
          <div style={{ borderTop: "1px solid #E1DED3", paddingTop: 10, marginTop: 8 }}>
            <div className="mono" style={{ fontSize: 10.5, color: "#6B7390", marginBottom: 6, letterSpacing: ".12em" }}>REFERENCES</div>
            {data.citations.map((c) => (
              <div key={c.key} style={{ fontSize: 12, marginBottom: 3, color: "#4A5270" }}>
                <span className="mono" style={{ color: "#8A90A8" }}>{c.key}</span> {c.authors ? c.authors + ". " : ""}{c.title}{c.year ? ` (${c.year})` : ""}
              </div>
            ))}
          </div>
        )}
      </div>
      {data.notes && <div className="mono amber" style={{ fontSize: 11.5, marginTop: 10 }}>{data.notes}</div>}
    </div>
  );
}
