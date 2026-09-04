import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import Nav from "../components/Nav";
import GapMap from "../components/viz/GapMap";
import PowerCurve from "../components/viz/PowerCurve";
import StageRail from "../components/StageRail";
import { ActionButton, CostChip, Empty, KindBadge, SkeletonRows, Stat } from "../components/ui";
import { useToast } from "../components/Toast";
import { api } from "../api/client";
import { useAuth } from "../store/AuthContext";

/**
 * The workspace.
 *
 * The previous layout stacked eight equal cards down the page — every step
 * visible at once, most of them unusable, none of them indicating what to do
 * next. It read as a settings screen for a pipeline rather than a place to do
 * research.
 *
 * This version makes two structural bets:
 *
 *   1. **One stage at a time.** The pipeline is genuinely sequential, so the
 *      rail owns navigation and the panel shows only the active step. Locked
 *      stages say what unlocks them instead of rendering a dead card.
 *
 *   2. **The map never leaves.** Once computed it is pinned to the right column
 *      for the rest of the session. Reading a hypothesis while looking at the
 *      void it came from is the entire value of the thing; making the user
 *      scroll between them was throwing that away.
 */

const STAGES = [
  { key: "corpus",    label: "Corpus",      kind: "computed",    n: "01" },
  { key: "map",       label: "Gap map",     kind: "computed",    n: "02" },
  { key: "interpret", label: "Interpret",   kind: "interpreted", n: "03" },
  { key: "hypothesis",label: "Hypotheses",  kind: "interpreted", n: "04" },
  { key: "design",    label: "Design",      kind: "interpreted", n: "05" },
  { key: "power",     label: "Feasibility", kind: "computed",    n: "06", free: true },
  { key: "explain",   label: "Explain",     kind: "interpreted", n: "07" },
  { key: "draft",     label: "Draft",       kind: "interpreted", n: "08" },
];

const TESTS = [
  ["two_sample_t", "Two independent groups (t-test)"],
  ["paired_t", "Paired / within-subject (t-test)"],
  ["two_proportions", "Two proportions"],
  ["correlation", "Correlation"],
  ["anova", "Three or more groups (ANOVA)"],
];

export default function Workspace() {
  const { id } = useParams();
  const toast = useToast();
  const { setCredits } = useAuth();

  const [project, setProject] = useState(null);
  const [pricing, setPricing] = useState({});
  const [caps, setCaps] = useState({ reasoning: false });
  const [stage, setStage] = useState("corpus");
  const [busy, setBusy] = useState("");
  const [activeVoid, setActiveVoid] = useState(null);
  const [chosenHyp, setChosenHyp] = useState(null);

  const load = useCallback(() => api.getProject(id).then(setProject), [id]);

  useEffect(() => {
    load();
    api.pricing().then((p) => {
      setPricing(Object.fromEntries(p.actions.map((a) => [a.key, a])));
    }).catch(() => {});
    api.capabilities().then(setCaps).catch(() => {});
  }, [id, load]);

  const artifacts = project?.artifacts || {};
  const papers = project?.papers || [];
  const gapMap = artifacts.gap_map;
  const regions = useMemo(
    () => [...(gapMap?.voids || []), ...(gapMap?.channels || [])],
    [gapMap]
  );

  const lockedReason = useCallback((key) => {
    const needsModel = STAGES.find((s) => s.key === key)?.kind === "interpreted";
    if (needsModel && !caps.reasoning) return "Needs a reasoning provider";
    switch (key) {
      case "map": return papers.length ? null : "Ingest papers first";
      case "interpret":
      case "hypothesis":
        if (!gapMap) return "Compute the gap map first";
        return regions.length ? null : "No significant void to work from";
      case "design": return chosenHyp || artifacts.experiment_design ? null : "Pick a hypothesis first";
      case "explain": return Object.keys(artifacts).length ? null : "Run a step first";
      case "draft": return gapMap ? null : "Compute the gap map first";
      default: return null;
    }
  }, [caps.reasoning, papers.length, gapMap, regions.length, chosenHyp, artifacts]);

  // Resume where the work actually got to — but never land on a locked stage.
  // Picking the furthest *reached* step dropped users onto "🔒 Interpret" when
  // no reasoning provider was configured, with no way to act and no explanation
  // beyond a padlock. Walk back to the last step they can actually use.
  useEffect(() => {
    if (!project) return;
    setStage((current) => {
      if (current !== "corpus") return current;
      const order = ["draft", "explain", "power", "design", "hypothesis", "interpret", "map", "corpus"];
      const done = {
        draft: artifacts.draft_output, explain: artifacts.explain_findings,
        power: artifacts.power_analysis, design: artifacts.experiment_design,
        hypothesis: artifacts.hypothesis_gen, interpret: artifacts.gap_narrative,
        map: gapMap, corpus: papers.length > 0,
      };
      const reached = order.find((k) => done[k]) || "corpus";
      // From there, step forward to the first stage that is genuinely open.
      const keys = STAGES.map((s) => s.key);
      const from = keys.indexOf(reached);
      for (let i = from; i < keys.length; i++) {
        if (!lockedReason(keys[i])) return keys[i];
      }
      for (let i = from; i >= 0; i--) {
        if (!lockedReason(keys[i])) return keys[i];
      }
      return "corpus";
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project?.id, !!gapMap, papers.length, caps.reasoning]);

  /** Every mutating action funnels through here so charges and failures are
   *  reported once, consistently, instead of at eight call sites. */
  const run = useCallback(async (key, fn, label) => {
    setBusy(key);
    try {
      const res = await fn();
      if (res?.credits != null) setCredits(res.credits);
      if (res?.charged != null) toast.charged(res.charged, label);
      await load();
      return res;
    } catch (e) {
      toast.error(
        e.message,
        e.charged === 0 ? "Nothing was charged for this." : undefined
      );
    } finally {
      setBusy("");
    }
  }, [load, setCredits, toast]);

  const status = useMemo(() => ({
    corpus:     papers.length > 0,
    map:        !!gapMap,
    interpret:  !!artifacts.gap_narrative,
    hypothesis: !!artifacts.hypothesis_gen,
    design:     !!artifacts.experiment_design,
    power:      !!artifacts.power_analysis,
    explain:    !!artifacts.explain_findings,
    draft:      !!artifacts.draft_output,
  }), [papers.length, gapMap, artifacts]);


  if (!project) return <WorkspaceSkeleton />;

  const shared = { project, papers, artifacts, gapMap, regions, pricing, caps, busy, run,
                   activeVoid, setActiveVoid, chosenHyp, setChosenHyp, setStage, toast, load };

  return (
    <>
      <Nav />

      <header style={{
        borderBottom: "1px solid var(--line)",
        background: "var(--bg-1)",
        position: "sticky", top: "var(--nav-h)", zIndex: 40,
      }} className="glass">
        <div className="container-wide" style={{ paddingBlock: "var(--s5) 0" }}>
          <div className="between wrap" style={{ marginBottom: "var(--s4)" }}>
            <div style={{ minWidth: 0 }}>
              <h1 className="display" style={{ fontSize: "var(--t-2xl)", letterSpacing: "-0.03em" }}>
                {project.title}
              </h1>
              {project.question && (
                <p className="dim" style={{ fontSize: "var(--t-base)", marginTop: 4, maxWidth: 760 }}>
                  {project.question}
                </p>
              )}
            </div>
            <div className="row gap2 wrap">
              {caps.reasoning && caps.model && (
                <span className="pill" title={`Interpretation steps use ${caps.provider}`}>
                  <span className="dot" style={{ background: "var(--teal)" }} />
                  {caps.model}
                </span>
              )}
              <span className="pill">
                <span className="dot" style={{ background: "var(--teal)" }} />
                {papers.length} papers
              </span>
              {regions.length > 0 && (
                <span className="pill" style={{ borderColor: "var(--amber-edge)", color: "var(--amber)" }}>
                  {regions.length} significant {regions.length === 1 ? "region" : "regions"}
                </span>
              )}
            </div>
          </div>

          <StageRail stages={STAGES} active={stage} status={status}
                     lockedReason={lockedReason} onSelect={setStage} />
        </div>
      </header>

      <main className="container-wide" style={{ paddingBlock: "var(--s6) var(--s16)" }}>
        {!caps.reasoning && (
          <div className="note note-amber fade-in" style={{ marginBottom: "var(--s5)" }}>
            <strong>Interpretation steps are off.</strong> No reasoning provider is
            configured. Discovery, the gap map and the feasibility analysis all work
            without one — they are computed locally.
          </div>
        )}

        <div className="grid stack-md" style={{
          gridTemplateColumns: gapMap ? "minmax(0,1fr) minmax(0,0.85fr)" : "1fr",
          gap: "var(--s6)", alignItems: "start",
        }}>
          <div key={stage} className="fade-up" style={{ minWidth: 0 }}>
            <StagePanel stage={stage} {...shared} />
          </div>

          {gapMap && (
            <aside className="hide-md" style={{ position: "sticky", top: 190, minWidth: 0 }}>
              <MapPane gapMap={gapMap} regions={regions} activeVoid={activeVoid}
                       setActiveVoid={setActiveVoid} busy={busy}
                       onRecompute={() => run("gaps", () => api.gaps(id), "Gap map recomputed")} />
            </aside>
          )}
        </div>
      </main>
    </>
  );
}

/* ==========================================================================
   The map pane — pinned beside whatever stage is active
   ========================================================================== */
function MapPane({ gapMap, regions, activeVoid, setActiveVoid, busy, onRecompute }) {
  return (
    <div className="card" style={{ padding: "var(--s5)" }}>
      <div className="between" style={{ marginBottom: "var(--s4)" }}>
        <div className="row gap2">
          <h3 style={{ fontSize: "var(--t-md)" }}>Gap map</h3>
          <KindBadge kind="computed" />
        </div>
        <ActionButton className="btn btn-quiet btn-sm" busy={busy === "gaps"}
                      busyLabel="Recomputing…" onClick={onRecompute}>
          Recompute
        </ActionButton>
      </div>

      <GapMap data={gapMap} onSelectVoid={setActiveVoid} selectedVoidId={activeVoid?.id} />

      {regions.length > 0 && (
        <div className="stack gap2" style={{ marginTop: "var(--s4)" }}>
          {regions.map((v) => (
            <RegionRow key={v.id} region={v} active={activeVoid?.id === v.id}
                       onClick={() => setActiveVoid(activeVoid?.id === v.id ? null : v)} />
          ))}
        </div>
      )}
    </div>
  );
}

function RegionRow({ region, active, onClick }) {
  const channel = region.kind === "unbridged_channel";
  const tone = channel ? "var(--violet)" : "var(--amber)";
  return (
    <button onClick={onClick} className="card-hover" style={{
      textAlign: "left", cursor: "pointer", width: "100%",
      background: active ? "var(--bg-2)" : "transparent",
      // All four sides written longhand: mixing `border` with `borderLeftWidth`
      // makes React warn, and the override order is not guaranteed on rerender.
      borderStyle: "solid",
      borderWidth: "1px 1px 1px 2px",
      borderColor: `${active ? tone : "var(--line)"} ${active ? tone : "var(--line)"} ${active ? tone : "var(--line)"} ${tone}`,
      borderRadius: "var(--r-sm)", padding: "10px 12px",
    }}>
      <div className="between" style={{ gap: 8 }}>
        <span style={{ fontSize: "var(--t-base)", fontWeight: 500 }}>
          {channel ? "Unbridged channel" : "Interior void"}
        </span>
        <span className="mono tnum" style={{ fontSize: "var(--t-xs)", color: tone }}>
          p={region.p_value}
        </span>
      </div>
      {(region.flank_a_terms?.length > 0 || region.flank_b_terms?.length > 0) && (
        <div className="mono dim" style={{ fontSize: "var(--t-xs)", marginTop: 4, lineHeight: 1.5 }}>
          {(region.flank_a_terms || []).slice(0, 3).join(", ")}
          <span style={{ color: tone }}> ↔ </span>
          {(region.flank_b_terms || []).slice(0, 3).join(", ")}
        </div>
      )}
      <div className="mono faint" style={{ fontSize: "var(--t-xs)", marginTop: 3 }}>
        {(region.area_fraction * 100).toFixed(1)}% of field ·{" "}
        {(region.enclosure * 100).toFixed(0)}% enclosed ·{" "}
        {region.bordering_paper_indices?.length ?? 0} bordering papers
      </div>
    </button>
  );
}

/* ==========================================================================
   Stage router
   ========================================================================== */
function StagePanel(props) {
  switch (props.stage) {
    case "corpus":     return <CorpusStage {...props} />;
    case "map":        return <MapStage {...props} />;
    case "interpret":  return <InterpretStage {...props} />;
    case "hypothesis": return <HypothesisStage {...props} />;
    case "design":     return <DesignStage {...props} />;
    case "power":      return <PowerStage {...props} />;
    case "explain":    return <ExplainStage {...props} />;
    case "draft":      return <DraftStage {...props} />;
    default:           return null;
  }
}

function Panel({ title, kind, cost, free, action, children }) {
  return (
    <section className="card">
      <div className="between wrap" style={{ marginBottom: "var(--s5)", gap: "var(--s3)" }}>
        <div className="row gap3 wrap">
          <h2 style={{ fontSize: "var(--t-xl)" }}>{title}</h2>
          {kind && <KindBadge kind={kind} />}
          <CostChip spec={cost} free={free} />
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

/* ----------------------------------------------------------------- corpus */
function CorpusStage({ project, papers, pricing, busy, run, setStage, toast }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState(null);
  const [picked, setPicked] = useState({});
  const [fullText, setFullText] = useState(true);

  const chosen = useMemo(
    () => (results?.papers || []).filter((_, i) => picked[i]),
    [results, picked]
  );

  const search = () => run("search", async () => {
    const r = await api.search(query);
    setResults(r); setPicked({});
    return r;
  }, `Searched “${query.slice(0, 40)}”`);

  const ingest = () => run("ingest", async () => {
    const r = await api.ingest(project.id, chosen, fullText);
    setResults(null); setPicked({});
    if (r.skipped_duplicates) {
      toast.warn(`${r.skipped_duplicates} already in corpus`, "Duplicates would distort the density map.");
    }
    setStage("map");
    return r;
  }, `Ingested ${chosen.length} papers`);

  const allPicked = results?.papers?.length > 0 && chosen.length === results.papers.length;

  return (
    <div className="stack gap5">
      <Panel title="Build the corpus" kind="computed" cost={pricing.literature_search}>
        <div className="row gap2" style={{ marginBottom: "var(--s3)" }}>
          <input className="search-input grow" value={query} autoFocus
                 onChange={(e) => setQuery(e.target.value)}
                 placeholder="e.g. tau aggregation kinetics in neurodegeneration"
                 onKeyDown={(e) => e.key === "Enter" && query.length > 2 && search()} />
          <ActionButton busy={busy === "search"} busyLabel="Searching…"
                        disabled={query.length < 3} onClick={search}>
            Search
          </ActionButton>
        </div>
        <div className="mono faint" style={{ fontSize: "var(--t-xs)" }}>
          arXiv · OpenAlex · PubMed — searched together and deduplicated ·{" "}
          <kbd>↵</kbd> to search
        </div>

        {busy === "search" && (
          <div style={{ marginTop: "var(--s5)" }}>
            <div className="progress" style={{ marginBottom: "var(--s4)" }}><i /></div>
            <SkeletonRows rows={4} />
          </div>
        )}

        {results && busy !== "search" && (
          <div className="fade-up" style={{ marginTop: "var(--s5)" }}>
            <div className="between wrap" style={{ marginBottom: "var(--s3)", gap: "var(--s2)" }}>
              <span className="mono dim" style={{ fontSize: "var(--t-sm)" }}>
                <strong style={{ color: "var(--ink)" }}>{results.deduplicated_count}</strong> distinct
                from {results.raw_count} hits
                {results.duplicates_removed > 0 && ` · ${results.duplicates_removed} merged`}
              </span>
              <div className="row gap2">
                {Object.entries(results.per_source || {}).map(([k, v]) => (
                  <span key={k} className="tag tag-quiet">{k} {v}</span>
                ))}
                <button className="btn-quiet btn-sm mono"
                        onClick={() => setPicked(allPicked ? {}
                          : Object.fromEntries(results.papers.map((_, i) => [i, true])))}>
                  {allPicked ? "clear" : "select all"}
                </button>
              </div>
            </div>

            {results.sources_unavailable?.length > 0 && (
              <div className="note note-amber" style={{ marginBottom: "var(--s3)", fontSize: "var(--t-sm)" }}>
                Unavailable: {results.sources_unavailable.join(", ")}. Results are partial.
              </div>
            )}

            <div className="stack gap2 scroll-y" style={{ maxHeight: 380, paddingRight: 4 }}>
              {results.papers.map((p, i) => (
                <PaperPick key={i} paper={p} picked={!!picked[i]}
                           onToggle={() => setPicked((s) => ({ ...s, [i]: !s[i] }))} />
              ))}
            </div>

            <div className="row wrap gap4" style={{ marginTop: "var(--s5)" }}>
              <ActionButton className="btn btn-amber" busy={busy === "ingest"}
                            busyLabel="Ingesting…" disabled={!chosen.length} onClick={ingest}>
                Ingest {chosen.length || ""} paper{chosen.length === 1 ? "" : "s"}
              </ActionButton>
              <label className="row gap2 mono" style={{
                fontSize: "var(--t-sm)", color: "var(--ink-dim)", cursor: "pointer", marginBottom: 0,
              }}>
                <input type="checkbox" checked={fullText}
                       onChange={(e) => setFullText(e.target.checked)} />
                fetch open-access full text
              </label>
            </div>
            {fullText && (
              <div className="mono faint" style={{ fontSize: "var(--t-xs)", marginTop: 8 }}>
                Slower, and much better — limitations sections are where authors state what
                they could not do.
              </div>
            )}
          </div>
        )}

        {busy === "ingest" && (
          <div className="note note-teal" style={{ marginTop: "var(--s5)" }}>
            <div className="row gap3">
              <span className="spinner" />
              <span>Fetching metadata and open-access full text — this can take a minute for
              a large batch. Nothing is charged until it completes.</span>
            </div>
            <div className="progress" style={{ marginTop: 10 }}><i /></div>
          </div>
        )}
      </Panel>

      {papers.length > 0 && <CorpusList papers={papers} />}
    </div>
  );
}

function PaperPick({ paper, picked, onToggle }) {
  return (
    <label className="row gap3" style={{
      alignItems: "flex-start", cursor: "pointer", padding: "11px 13px",
      border: `1px solid ${picked ? "var(--teal-edge)" : "var(--line)"}`,
      background: picked ? "var(--teal-wash)" : "var(--bg-inset)",
      borderRadius: "var(--r-sm)", marginBottom: 0,
      transition: "border-color var(--fast), background var(--fast)",
    }}>
      <input type="checkbox" checked={picked} onChange={onToggle} style={{ marginTop: 3 }} />
      <span style={{ minWidth: 0 }}>
        <span style={{ fontSize: "var(--t-base)", fontWeight: 500, display: "block" }}>
          {paper.title}
        </span>
        <span className="mono faint" style={{ fontSize: "var(--t-xs)", display: "block", marginTop: 3 }}>
          {paper.year || "n.d."} · {paper.venue || paper.source} ·{" "}
          <span className="tnum">{paper.citation_count || 0}</span> citations
          {paper.is_open_access && " · open access"}
          {paper.also_in?.length > 0 && ` · also in ${paper.also_in.join(", ")}`}
        </span>
      </span>
    </label>
  );
}

function CorpusList({ papers }) {
  const [q, setQ] = useState("");
  const withText = papers.filter((p) => p.fulltext_source && p.fulltext_source !== "none").length;
  const shown = q
    ? papers.filter((p) => (p.title + p.venue + p.authors).toLowerCase().includes(q.toLowerCase()))
    : papers;

  return (
    <Panel title={`Corpus · ${papers.length}`} kind="computed"
           action={
             <input className="search-input" value={q} onChange={(e) => setQ(e.target.value)}
                    placeholder="Filter corpus…" style={{ maxWidth: 220, fontSize: "var(--t-sm)" }} />
           }>
      <div className="row gap2 wrap" style={{ marginBottom: "var(--s4)" }}>
        <span className="tag tag-teal">{withText} with full text</span>
        <span className="tag tag-quiet">{papers.length - withText} abstract only</span>
      </div>
      <div className="stack gap1 scroll-y" style={{ maxHeight: 460, paddingRight: 4 }}>
        {shown.map((p) => (
          <a key={p.id} href={p.url} target="_blank" rel="noreferrer"
             className="card-hover" style={{
               display: "block", padding: "9px 12px", border: "1px solid var(--line)",
               borderRadius: "var(--r-sm)", fontSize: "var(--t-base)",
             }}>
            {p.title}
            <span className="mono faint" style={{ display: "block", fontSize: "var(--t-xs)", marginTop: 2 }}>
              {p.year || "n.d."} · {p.venue || p.source} ·{" "}
              <span className="tnum">{p.citation_count || 0}</span> cites
              {p.fulltext_source && p.fulltext_source !== "none" && ` · ${p.fulltext_source}`}
              {p.is_retracted && " · ⚠ RETRACTED"}
            </span>
          </a>
        ))}
        {shown.length === 0 && (
          <p className="dim mono" style={{ fontSize: "var(--t-sm)", padding: "var(--s5)" }}>
            Nothing matches “{q}”.
          </p>
        )}
      </div>
    </Panel>
  );
}

/* -------------------------------------------------------------------- map */
function MapStage({ project, papers, gapMap, pricing, busy, run, setStage }) {
  const compute = () => run("gaps", () => api.gaps(project.id), "Gap map computed");

  if (!papers.length) {
    return (
      <Panel title="Map the gaps" kind="computed" cost={pricing.gap_map}>
        <Empty icon="◎" title="No corpus yet" locked
               action={<button className="btn btn-ghost" onClick={() => setStage("corpus")}>
                 Go to Corpus
               </button>}>
          The map needs papers before it can measure anything. Search and ingest at least
          eight — below that, sparsity is indistinguishable from an incomplete search.
        </Empty>
      </Panel>
    );
  }

  return (
    <Panel title="Map the gaps" kind="computed" cost={pricing.gap_map}
           action={
             // Once a map exists the pinned pane owns Recompute; a second one
             // here just duplicates the control beside itself.
             gapMap ? null : (
               <ActionButton busy={busy === "gaps"} busyLabel="Computing…" onClick={compute}>
                 Compute over {papers.length} papers
               </ActionButton>
             )
           }>
      {busy === "gaps" && (
        <div className="note note-teal" style={{ marginBottom: "var(--s5)" }}>
          <div className="row gap3">
            <span className="spinner" />
            <span>Embedding, projecting, and racing every empty region against 99 simulations
            of a randomly scattered field.</span>
          </div>
          <div className="progress" style={{ marginTop: 10 }}><i /></div>
        </div>
      )}

      {!gapMap ? (
        <Empty icon="◎" title="Ready to compute">
          Positions, density and every void's p-value are calculated here — no model is
          involved, and nothing is reported that a spatially-random corpus would also
          produce.
        </Empty>
      ) : (
        <MapReadout gapMap={gapMap} />
      )}
    </Panel>
  );
}

function MapReadout({ gapMap }) {
  const m = gapMap.method || {};
  const n = gapMap.null_model || {};
  return (
    <div className="stack gap5 fade-up">
      <div className="grid auto-fit-sm">
        <Stat label="papers" value={gapMap.n_papers} />
        <Stat label="clusters" value={(gapMap.clusters || []).length} />
        <Stat label="candidates tested" value={n.candidates_tested ?? "—"} />
        <Stat label="significant" value={n.candidates_significant ?? 0}
              tone={n.candidates_significant ? "var(--amber)" : undefined} />
        <Stat label="projection fidelity"
              value={`${((m.trustworthiness || 0) * 100).toFixed(0)}%`}
              tone={(m.trustworthiness || 0) < 0.8 ? "var(--amber)" : "var(--teal)"}
              note={(m.trustworthiness || 0) < 0.8 ? "read loosely" : "reliable"} />
        <Stat label="detection limit"
              value={n.detection_limit_area_fraction != null
                ? `${(n.detection_limit_area_fraction * 100).toFixed(1)}%` : "—"}
              note="smallest visible void" />
      </div>

      {gapMap.interpretation && (
        <p style={{ fontSize: "var(--t-md)", lineHeight: 1.7 }}>{gapMap.interpretation}</p>
      )}
      {gapMap.caveat && <div className="note note-amber">{gapMap.caveat}</div>}
      {n.detection_limit_note && (
        <p className="mono faint" style={{ fontSize: "var(--t-xs)", lineHeight: 1.7 }}>
          {n.detection_limit_note}
        </p>
      )}
    </div>
  );
}

/* -------------------------------------------------------------- interpret */
function InterpretStage({ project, papers, artifacts, regions, pricing, caps, busy, run, setStage }) {
  const data = artifacts.gap_narrative;
  const go = () => run("narrate", () => api.interpretGaps(project.id), "Voids interpreted");

  if (!caps.reasoning) return <NeedsModel title="Interpret the voids" cost={pricing.gap_narrative} />;
  if (!regions.length) {
    return (
      <Panel title="Interpret the voids" kind="interpreted" cost={pricing.gap_narrative}>
        <Empty icon="◇" title="Nothing significant to interpret" locked
               action={<button className="btn btn-ghost" onClick={() => setStage("map")}>Back to the map</button>}>
          The map found no region emptier than chance would produce. That is a real result —
          the literature here is evenly worked. Widen the corpus or reframe the question.
        </Empty>
      </Panel>
    );
  }

  return (
    <Panel title="Interpret the voids" kind="interpreted" cost={pricing.gap_narrative}
           action={
             <ActionButton className="btn btn-ghost" busy={busy === "narrate"}
                           busyLabel="Reading…" onClick={go}>
               {data ? "Re-read" : "Interpret"}
             </ActionButton>
           }>
      {!data ? (
        <Empty icon="◇" title="Ready to read">
          The model reads the papers bordering each computed void and explains what is
          missing — and whether it is missing because the question is open, or because it
          was tried and never published.
        </Empty>
      ) : (
        <div className="stack gap5 fade-up">
          <p style={{ fontSize: "var(--t-md)", lineHeight: 1.7 }}>{data.summary}</p>
          {(data.voids || []).map((v, i) => (
            <div key={i} className="card card-inset">
              <h3 style={{ fontSize: "var(--t-md)", color: "var(--amber)", marginBottom: "var(--s3)" }}>
                {v.title}
              </h3>
              <Field label="what is missing" value={v.what_is_missing} />
              <Field label="why it might be empty" value={v.why_it_might_be_empty} />
              <Field label="how to check" value={v.how_to_check} />
              {v.evidence_paper_indices?.length > 0 && (
                <div className="mono faint" style={{ fontSize: "var(--t-xs)", marginTop: 10 }}>
                  grounded in:{" "}
                  {v.evidence_paper_indices.map((idx) => papers[idx]?.title?.slice(0, 42) || `#${idx}`)
                    .join(" · ")}
                </div>
              )}
            </div>
          ))}
          {(data.caveats || []).length > 0 && (
            <ul className="stack gap2" style={{
              margin: 0, paddingLeft: 18, fontSize: "var(--t-sm)", color: "var(--amber)",
            }}>
              {data.caveats.map((c, i) => <li key={i}>{c}</li>)}
            </ul>
          )}
        </div>
      )}
    </Panel>
  );
}

function Field({ label, value }) {
  if (!value) return null;
  return (
    <div style={{ marginBottom: "var(--s3)" }}>
      <div className="mono faint" style={{ fontSize: "var(--t-xs)", letterSpacing: "0.04em" }}>
        {label}
      </div>
      <p className="dim" style={{ fontSize: "var(--t-base)", marginTop: 2 }}>{value}</p>
    </div>
  );
}

/* ------------------------------------------------------------- hypothesis */
function HypothesisStage({ project, artifacts, regions, pricing, caps, busy, run,
                           activeVoid, chosenHyp, setChosenHyp, setStage }) {
  const data = artifacts.hypothesis_gen;
  const target = activeVoid || regions[0];
  const go = () => run("hyp", () => api.hypotheses(project.id, target?.id || ""), "Hypotheses generated");

  if (!caps.reasoning) return <NeedsModel title="Hypotheses" cost={pricing.hypothesis_gen} />;

  return (
    <Panel title="Turn a void into hypotheses" kind="interpreted" cost={pricing.hypothesis_gen}
           action={
             <ActionButton className="btn btn-ghost" busy={busy === "hyp"} busyLabel="Thinking…"
                           disabled={!target} onClick={go}>
               {data ? "Regenerate" : "Generate"}
             </ActionButton>
           }>
      {target && (
        <div className="note note-quiet" style={{ marginBottom: "var(--s5)", fontSize: "var(--t-sm)" }}>
          Working from <strong>{target.id}</strong> (p={target.p_value}) —{" "}
          {activeVoid ? "selected on the map" : "the most significant region"}. Click another
          region on the map to switch.
        </div>
      )}

      {!data ? (
        <Empty icon="✳" title="No hypotheses yet">
          Each hypothesis states a measurable claim, cites the corpus papers that motivate
          it, describes what would refute it, and proposes an effect size with a reason for
          that magnitude.
        </Empty>
      ) : (
        <div className="stack gap4 fade-up">
          {(data.hypotheses || []).map((h, i) => {
            const active = chosenHyp === h.statement;
            return (
              <div key={i} className="card card-inset card-hover" style={{
                borderColor: active ? "var(--teal)" : "var(--line)",
              }}>
                <p style={{ fontSize: "var(--t-md)", marginBottom: "var(--s3)" }}>{h.statement}</p>
                <Field label="rationale" value={h.rationale} />
                <Field label="how it could be wrong" value={h.how_it_could_be_wrong} />
                <div className="between wrap" style={{ marginTop: "var(--s3)", gap: "var(--s2)" }}>
                  <span className="row gap2 wrap">
                    <span className="tag tag-quiet">{h.suggested_test}</span>
                    <span className="tag tag-quiet">effect {h.suggested_effect_size}</span>
                  </span>
                  <button className={`btn btn-sm ${active ? "btn-primary" : "btn-ghost"}`}
                          onClick={() => { setChosenHyp(h.statement); setStage("design"); }}>
                    {active ? "selected" : "design experiment →"}
                  </button>
                </div>
                {h.effect_size_justification && (
                  <p className="mono faint" style={{ fontSize: "var(--t-xs)", marginTop: 10 }}>
                    effect size basis: {h.effect_size_justification}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </Panel>
  );
}

/* ----------------------------------------------------------------- design */
function DesignStage({ project, artifacts, pricing, caps, busy, run, chosenHyp, setStage }) {
  const data = artifacts.experiment_design;
  const go = () => run("exp", () => api.experiment(project.id, chosenHyp), "Experiment designed");

  if (!caps.reasoning) return <NeedsModel title="Design the experiment" cost={pricing.experiment_design} />;

  return (
    <Panel title="Design the experiment" kind="interpreted" cost={pricing.experiment_design}
           action={
             <ActionButton className="btn btn-ghost" busy={busy === "exp"} busyLabel="Designing…"
                           disabled={!chosenHyp} onClick={go}>
               Design
             </ActionButton>
           }>
      {!chosenHyp && !data ? (
        <Empty icon="⚗" title="Pick a hypothesis first" locked
               action={<button className="btn btn-ghost" onClick={() => setStage("hypothesis")}>
                 Go to Hypotheses
               </button>}>
          The design is built around one specific claim, and it returns the parameters the
          power analysis needs — test, effect size, comparison count and expected attrition.
        </Empty>
      ) : !data ? (
        <Empty icon="⚗" title="Ready to design">
          <span className="mono" style={{ fontSize: "var(--t-sm)" }}>{chosenHyp}</span>
        </Empty>
      ) : (
        <DesignView data={data} onSize={() => setStage("power")} />
      )}
    </Panel>
  );
}

function DesignView({ data, onSize }) {
  const d = data.design || {};
  const Row = ({ label, value }) => value ? (
    <div className="row gap3" style={{ alignItems: "flex-start", marginBottom: 6 }}>
      <span className="mono faint" style={{ fontSize: "var(--t-xs)", minWidth: 108, flex: "none", paddingTop: 2 }}>
        {label}
      </span>
      <span className="dim" style={{ fontSize: "var(--t-base)" }}>
        {Array.isArray(value) ? value.join(", ") : value}
      </span>
    </div>
  ) : null;

  return (
    <div className="stack gap5 fade-up">
      <p style={{ fontSize: "var(--t-md)", color: "var(--amber)" }}>{data.hypothesis}</p>
      <div>
        <Row label="type" value={d.type} />
        <Row label="independent" value={d.independent_vars} />
        <Row label="dependent" value={d.dependent_vars} />
        <Row label="controls" value={d.controls} />
        <Row label="metrics" value={d.metrics} />
        <Row label="confounds" value={d.confounds_addressed} />
        <Row label="test" value={data.statistical_test} />
        <Row label="comparisons" value={data.planned_comparisons} />
      </div>

      {(d.conditions || []).length > 0 && (
        <div>
          <div className="mono faint" style={{ fontSize: "var(--t-xs)", marginBottom: 8 }}>CONDITIONS</div>
          <div className="grid auto-fit-sm">
            {d.conditions.map((c, i) => (
              <div key={i} className="card card-inset" style={{ padding: "9px 12px" }}>
                <strong style={{ fontSize: "var(--t-base)" }}>{c.name}</strong>
                <span className="dim" style={{ fontSize: "var(--t-sm)", display: "block" }}>{c.note}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {(data.protocol || []).length > 0 && (
        <div>
          <div className="mono faint" style={{ fontSize: "var(--t-xs)", marginBottom: 8 }}>PROTOCOL</div>
          <ol className="dim" style={{ margin: 0, paddingLeft: 18, fontSize: "var(--t-base)", lineHeight: 1.8 }}>
            {data.protocol.map((s, i) => <li key={i}>{s}</li>)}
          </ol>
        </div>
      )}

      {data.feasibility && !data.feasibility.error && (
        <div className="note note-teal">
          <div className="mono" style={{ fontSize: "var(--t-xs)", marginBottom: 6 }}>SIZED AUTOMATICALLY</div>
          <p style={{ fontSize: "var(--t-base)", color: "var(--ink)" }}>{data.feasibility.verdict}</p>
          <button className="btn btn-ghost btn-sm" style={{ marginTop: 12 }} onClick={onSize}>
            Adjust in the feasibility tool →
          </button>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ power */
function PowerStage({ project, artifacts, toast, load }) {
  const design = artifacts.experiment_design;
  const [params, setParams] = useState({
    test: "two_sample_t", effect: 0.5, power: 0.8, alpha: 0.05,
    groups: 3, comparisons: 1, attrition: 0, cost_per_unit: "", budget: "",
  });
  const [report, setReport] = useState(artifacts.power_analysis || null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!design) return;
    setParams((p) => ({
      ...p,
      test: design.statistical_test || p.test,
      effect: design.expected_effect_size ?? p.effect,
      comparisons: design.planned_comparisons ?? p.comparisons,
      attrition: design.expected_attrition ?? p.attrition,
    }));
  }, [design]);

  const set = (k) => (e) => {
    const raw = e.target.value;
    setParams((p) => ({ ...p, [k]: e.target.type === "number" && raw !== "" ? Number(raw) : raw }));
  };

  const compute = async (save = false) => {
    setBusy(true);
    try {
      const r = await api.power({
        ...params, project_id: project.id, save,
        cost_per_unit: params.cost_per_unit === "" ? null : Number(params.cost_per_unit),
        budget: params.budget === "" ? null : Number(params.budget),
      });
      setReport(r.result);
      if (save) { await load(); toast.ok("Saved to project"); }
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel title="Power & feasibility" kind="computed" free
           action={<span className="mono" style={{ fontSize: "var(--t-sm)", color: "var(--teal)" }}>
             0 credits, always
           </span>}>
      <p className="dim" style={{ fontSize: "var(--t-base)", marginBottom: "var(--s5)", maxWidth: 720 }}>
        The same arithmetic as G*Power or R's <code className="mono">pwr</code>, and checkable
        against either. It answers how many subjects you need, what you can afford, and
        whether the study can detect anything worth finding.
      </p>

      <div className="grid auto-fit-sm" style={{ marginBottom: "var(--s4)", gap: "var(--s3)" }}>
        <Ctl label="test">
          <select value={params.test} onChange={set("test")}>
            {TESTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </Ctl>
        <Ctl label="effect size">
          <input type="number" step="0.05" value={params.effect} onChange={set("effect")} />
        </Ctl>
        <Ctl label="target power">
          <input type="number" step="0.05" min="0.05" max="0.99" value={params.power} onChange={set("power")} />
        </Ctl>
        <Ctl label="alpha">
          <input type="number" step="0.01" min="0.001" max="0.5" value={params.alpha} onChange={set("alpha")} />
        </Ctl>
        <Ctl label="comparisons">
          <input type="number" min="1" value={params.comparisons} onChange={set("comparisons")} />
        </Ctl>
        <Ctl label="attrition">
          <input type="number" step="0.05" min="0" max="0.9" value={params.attrition} onChange={set("attrition")} />
        </Ctl>
        <Ctl label="cost per unit">
          <input type="number" min="0" placeholder="optional" value={params.cost_per_unit} onChange={set("cost_per_unit")} />
        </Ctl>
        <Ctl label="total budget">
          <input type="number" min="0" placeholder="optional" value={params.budget} onChange={set("budget")} />
        </Ctl>
      </div>

      <div className="row gap3 wrap" style={{ marginBottom: "var(--s6)" }}>
        <ActionButton busy={busy} busyLabel="Computing…" onClick={() => compute(false)}>
          Compute
        </ActionButton>
        {report && (
          <button className="btn btn-ghost" disabled={busy} onClick={() => compute(true)}>
            Save to project
          </button>
        )}
      </div>

      {report ? <PowerCurve data={report} /> : (
        <Empty icon="∿" title="Set your assumptions">
          Add a per-unit cost and a budget and it will also tell you the smallest effect
          your money could actually detect — the number that decides whether a study is
          worth running.
        </Empty>
      )}
    </Panel>
  );
}

function Ctl({ label, children }) {
  return (
    <label style={{ display: "block", marginBottom: 0 }}>
      <span className="field-label">{label}</span>
      {children}
    </label>
  );
}

/* ---------------------------------------------------------------- explain */
function ExplainStage({ project, artifacts, pricing, caps, busy, run }) {
  const data = artifacts.explain_findings;
  const go = () => run("explain", () => api.explain(project.id), "Synthesis written");
  if (!caps.reasoning) return <NeedsModel title="Explain where this stands" cost={pricing.explain_findings} />;

  return (
    <Panel title="Explain where this stands" kind="interpreted" cost={pricing.explain_findings}
           action={
             <ActionButton className="btn btn-ghost" busy={busy === "explain"}
                           busyLabel="Synthesising…" onClick={go}>
               {data ? "Rewrite" : "Explain"}
             </ActionButton>
           }>
      {!data ? (
        <Empty icon="◈" title="No synthesis yet">
          A plain-language summary of what the analysis established and what it did not —
          with the confidence level justified rather than asserted.
        </Empty>
      ) : (
        <div className="stack gap5 fade-up">
          <h3 style={{ fontSize: "var(--t-lg)", color: "var(--teal)" }}>{data.headline}</h3>
          <p style={{ fontSize: "var(--t-md)", lineHeight: 1.75 }}>{data.plain}</p>
          <div className="grid stack-sm" style={{ gridTemplateColumns: "1fr 1fr", gap: "var(--s5)" }}>
            <Bullets title="ESTABLISHED" items={data.what_is_established} tone="var(--teal)" />
            <Bullets title="STILL OPEN" items={data.what_is_still_open} tone="var(--amber)" />
          </div>
          <Bullets title="NEXT STEPS" items={data.next_steps} />
          <div>
            <span className="pill">confidence: {data.confidence}</span>
            {data.confidence_reasoning && (
              <p className="mono faint" style={{ fontSize: "var(--t-xs)", marginTop: 8 }}>
                {data.confidence_reasoning}
              </p>
            )}
          </div>
        </div>
      )}
    </Panel>
  );
}

function Bullets({ title, items, tone }) {
  if (!items?.length) return null;
  return (
    <div>
      <div className="mono" style={{ fontSize: "var(--t-xs)", color: tone || "var(--ink-faint)", marginBottom: 8 }}>
        {title}
      </div>
      <ul className="dim" style={{ margin: 0, paddingLeft: 18, fontSize: "var(--t-base)", lineHeight: 1.75 }}>
        {items.map((s, i) => <li key={i}>{s}</li>)}
      </ul>
    </div>
  );
}

/* ------------------------------------------------------------------ draft */
function DraftStage({ project, artifacts, gapMap, pricing, caps, busy, run, toast }) {
  const [format, setFormat] = useState("grant_aims");
  const data = artifacts.draft_output;
  const go = () => run("draft", () => api.draft(project.id, format), "Document drafted");

  if (!caps.reasoning) return <NeedsModel title="Draft a document" cost={pricing.draft_output} />;
  if (!gapMap) {
    return (
      <Panel title="Draft a document" kind="interpreted" cost={pricing.draft_output}>
        <Empty icon="▤" title="Compute the gap map first" locked>
          A draft is assembled from the project's computed artifacts. Without a map there is
          nothing grounded to write from.
        </Empty>
      </Panel>
    );
  }

  return (
    <Panel title="Draft a document" kind="interpreted" cost={pricing.draft_output}
           action={
             <div className="row gap2">
               <select value={format} onChange={(e) => setFormat(e.target.value)} style={{ width: "auto" }}>
                 <option value="grant_aims">Grant — Specific Aims</option>
                 <option value="related_work">Paper — Related Work</option>
                 <option value="prereg">Preregistration</option>
               </select>
               <ActionButton busy={busy === "draft"} busyLabel="Drafting…" onClick={go}>
                 Draft
               </ActionButton>
             </div>
           }>
      {!data ? (
        <Empty icon="▤" title="Nothing drafted yet">
          Every citation resolves to a paper in your corpus, and the draft arrives with a
          checklist of what you must verify before it goes anywhere.
        </Empty>
      ) : (
        <DraftView data={data} toast={toast} />
      )}
    </Panel>
  );
}

function draftToMarkdown(d) {
  const cites = (d.citations || [])
    .map((c) => `${c.key} ${c.authors ? c.authors + ". " : ""}${c.title}${c.year ? ` (${c.year})` : ""}. ${c.venue || ""}${c.doi ? " doi:" + c.doi : ""}`)
    .join("\n");
  const verify = (d.disclosure?.must_verify || [])
    .concat(d.claims_needing_verification || [])
    .map((v) => `- [ ] ${v}`).join("\n");
  return `# ${d.title}\n\n` +
    (d.sections || []).map((s) => `## ${s.heading}\n\n${s.body}`).join("\n\n") +
    (cites ? `\n\n## References\n\n${cites}` : "") +
    (verify ? `\n\n---\n\n## Verify before submitting\n\n${verify}` : "");
}

function DraftView({ data, toast }) {
  const md = draftToMarkdown(data);
  const checklist = (data.disclosure?.must_verify || []).concat(data.claims_needing_verification || []);

  const copy = async () => {
    try { await navigator.clipboard.writeText(md); toast.ok("Copied as markdown"); }
    catch { toast.error("Clipboard unavailable"); }
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([md], { type: "text/markdown" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = (data.title || "draft").toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 60) + ".md";
    a.click();
    URL.revokeObjectURL(url);
    toast.ok("Downloaded");
  };

  return (
    <div className="stack gap5 fade-up">
      <div className="between wrap" style={{ gap: "var(--s3)" }}>
        <div>
          <div className="display" style={{ fontSize: "var(--t-lg)" }}>{data.title}</div>
          <div className="mono faint" style={{ fontSize: "var(--t-xs)", marginTop: 3 }}>
            <span className="tnum">{data.word_count}</span> words ·{" "}
            <span className="tnum">{(data.citations || []).length}</span> sources
          </div>
        </div>
        <div className="row gap2">
          <button className="btn btn-ghost btn-sm" onClick={copy}>Copy markdown</button>
          <button className="btn btn-ghost btn-sm" onClick={download}>Download .md</button>
        </div>
      </div>

      {/* The checklist leads. It is the part that keeps the author out of
          trouble, and nobody scrolls to the bottom of a draft to find it. */}
      {checklist.length > 0 && (
        <div className="note note-amber">
          <div className="mono" style={{ fontSize: "var(--t-xs)", marginBottom: 8, letterSpacing: "0.06em" }}>
            VERIFY BEFORE THIS GOES ANYWHERE
          </div>
          <ul className="stack gap2" style={{ margin: 0, paddingLeft: 18, color: "var(--ink-dim)", fontSize: "var(--t-base)" }}>
            {checklist.map((c, i) => <li key={i}>{c}</li>)}
          </ul>
        </div>
      )}

      {(data.sections || []).map((s, i) => (
        <div key={i}>
          <h3 className="display" style={{ fontSize: "var(--t-base)", color: "var(--teal)", marginBottom: 6 }}>
            {s.heading}
          </h3>
          <p style={{ fontSize: "var(--t-base)", lineHeight: 1.8 }}>{s.body}</p>
        </div>
      ))}

      {(data.citations || []).length > 0 && (
        <div style={{ borderTop: "1px solid var(--line)", paddingTop: "var(--s4)" }}>
          <div className="mono faint" style={{ fontSize: "var(--t-xs)", marginBottom: 8 }}>REFERENCES</div>
          {data.citations.map((c) => (
            <div key={c.key} className="dim" style={{ fontSize: "var(--t-sm)", marginBottom: 4 }}>
              <span className="mono faint">{c.key}</span>{" "}
              {c.authors ? c.authors + ". " : ""}{c.title}
              {c.year ? ` (${c.year})` : ""}{c.venue ? `. ${c.venue}` : ""}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ misc */
function NeedsModel({ title, cost }) {
  return (
    <Panel title={title} kind="interpreted" cost={cost}>
      <Empty icon="○" title="Reasoning provider not configured" locked>
        This step needs a language model. Set{" "}
        <code className="mono">LLM_PROVIDER</code> to{" "}
        <code className="mono">anthropic</code> or <code className="mono">openai</code> in the
        backend environment, with the matching API key. Everything computed —
        discovery, the gap map, the power analysis — works without it.
      </Empty>
    </Panel>
  );
}

function WorkspaceSkeleton() {
  return (
    <>
      <Nav />
      <main className="container-wide" style={{ paddingBlock: "var(--s8)" }}>
        <div className="skel" style={{ height: 34, width: 320, marginBottom: 12 }} />
        <div className="skel" style={{ height: 18, width: 480, marginBottom: 28 }} />
        <div className="row gap2" style={{ marginBottom: 28 }}>
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="skel" style={{ height: 30, width: 96, borderRadius: 999 }} />
          ))}
        </div>
        <div className="grid stack-md" style={{ gridTemplateColumns: "1fr 0.85fr", gap: "var(--s6)" }}>
          <div className="skel" style={{ height: 420 }} />
          <div className="skel" style={{ height: 420 }} />
        </div>
      </main>
    </>
  );
}
