import { Link } from "react-router-dom";
import { useEffect, useMemo, useState } from "react";
import Nav from "../components/Nav";
import Footer from "../components/Footer";
import Reveal from "../components/Reveal";
import Atlas from "../components/viz/Atlas";
import GapMap from "../components/viz/GapMap";
import SimChart from "../components/viz/SimChart";
import LoopOrbit from "../components/LoopOrbit";
import { FALLBACK_SOURCES, SourceMark, colorFor } from "../components/sources";
import { api } from "../api/client";

const FALLBACK_PRICING = {
  plans: [
    { key: "free", name: "Explorer", price_usd: 0, monthly_credits: 50, blurb: "Kick the tires. Enough to map one small corpus." },
    { key: "researcher", name: "Researcher", price_usd: 29, monthly_credits: 1000, blurb: "For an individual pushing on one hard question." },
    { key: "lab", name: "Lab", price_usd: 99, monthly_credits: 5000, blurb: "Shared allowance for a team working a research program." },
  ],
  examples: [
    { label: "Ingest 5 papers", credits: 10 },
    { label: "Ingest 5 papers + map gaps", credits: 20 },
    { label: "Full loop on 5 papers", credits: 60 },
  ],
};

/* Deterministic demo data for the showcase sections. */
function demoGapData() {
  let s = 7;
  const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  const clusters = [
    { name: "robust training", cx: 0.2, cy: 0.3 },
    { name: "domain shift", cx: 0.78, cy: 0.22 },
    { name: "data scarcity", cx: 0.3, cy: 0.82 },
    { name: "benchmarks", cx: 0.84, cy: 0.78 },
  ];
  const titles = [
    "Distributionally robust optimization at scale", "Invariant risk minimization revisited",
    "A survey of covariate shift", "Few-shot learning under label noise", "WILDS: a benchmark of in-the-wild shifts",
    "Group DRO for subpopulation shift", "Data-efficient fine-tuning", "Calibration under dataset shift",
  ];
  const nodes = [];
  clusters.forEach((c, ci) => {
    for (let k = 0; k < 9; k++) {
      nodes.push({
        id: `d${ci}-${k}`, cluster: c.name, year: 2016 + Math.floor(rnd() * 9),
        label: titles[(ci * 9 + k) % titles.length],
        x: c.cx + (rnd() - 0.5) * 0.24, y: c.cy + (rnd() - 0.5) * 0.22,
      });
    }
  });
  const edges = [];
  nodes.forEach((n, i) => {
    const j = i + 1 < nodes.length && nodes[i + 1].cluster === n.cluster ? i + 1 : null;
    if (j != null) edges.push({ source: n.id, target: nodes[j].id });
    if (i % 5 === 0) edges.push({ source: n.id, target: nodes[(i + 11) % nodes.length].id });
  });
  return {
    graph: { nodes, edges },
    clusters: clusters.map((c) => ({ name: c.name, size: 9 })),
    gaps: [
      { title: "Robust objectives under extreme data scarcity — asserted, never measured." },
      { title: "Cross-domain transfer of shift-robust models — claimed, not shown." },
    ],
  };
}

const DEMO_SIM = {
  x_label: "training examples per class",
  series: [5, 10, 20, 40, 80, 160].map((x, i) => ({ x, standard: 0.32 + i * 0.07, robust: 0.41 + i * 0.085 - i * i * 0.004 })),
};

const DOCS = {
  "Specific Aims": {
    title: "Specific Aims — Robustness Under Scarcity",
    body: [
      ["Overview", "Shift-robust objectives are widely assumed to degrade gracefully when labelled data is scarce, yet across 38 ingested studies none measures this regime directly [1–4]."],
      ["Aim 1", "Quantify the robustness gap between standard and DRO objectives across five data-scarcity levels."],
      ["Aim 2", "Test whether gains transfer across domains, addressing Gap B identified in the corpus map."],
    ],
  },
  "Related Work": {
    title: "Related Work",
    body: [
      ["Robust training", "Distributionally robust optimization [1] and invariant risk minimization [2] target worst-group performance…"],
      ["Data scarcity", "Few-shot methods [5] study low-data regimes but rarely under shift, leaving the intersection open…"],
    ],
  },
  Preregistration: {
    title: "Preregistration",
    body: [
      ["Hypothesis", "H₁: Robust objectives retain ≥ 8 pp more worst-group accuracy than ERM at ≤ 20 examples/class."],
      ["Design", "2 × 5 factorial; 10 seeds per cell; primary outcome worst-group accuracy; α = 0.05."],
    ],
  },
};

const FAQ = [
  ["Is Lacuna a search engine?", "No. Search is step one. Lacuna's job is what comes after — mapping where the literature is dense and where it's silent, then turning those silences into hypotheses, experiment designs and drafts you can act on."],
  ["Where do the papers come from?", "Only open scholarly infrastructure: OpenAlex, Semantic Scholar, Crossref, Europe PMC (which covers PubMed and bioRxiv/medRxiv preprints), arXiv, DOAJ and CORE. Results are merged and de-duplicated by DOI and title, and every paper shows which sources found it."],
  ["Can I trust the gaps it finds?", "Treat them as leads, not verdicts. Every gap comes with a rationale and a confidence score, and the final synthesis states its confidence plainly. Lacuna is built to make your judgement faster, not to replace it."],
  ["How does pricing work?", "You buy credits. Each action — searching, ingesting a paper, mapping gaps, running a simulation — has a fixed, visible cost shown before you run it. No metered surprises."],
  ["Do I need an account or API keys to try it?", "No. The demo just asks for your name and gives you free credits. The whole product also runs without any API keys; add a Claude key later for live reasoning."],
];

export default function Landing() {
  const [pricing, setPricing] = useState(FALLBACK_PRICING);
  const [sources, setSources] = useState(FALLBACK_SOURCES);
  const [doc, setDoc] = useState("Specific Aims");
  const gapData = useMemo(demoGapData, []);

  useEffect(() => {
    api.pricing().then(setPricing).catch(() => {});
    api.sources().then((s) => Array.isArray(s) && s.length && setSources(s)).catch(() => {});
  }, []);

  return (
    <>
      <Nav />

      {/* ================= HERO ================= */}
      <section className="container split-2" style={{
        display: "grid", gridTemplateColumns: "1fr 1.05fr", gap: 32, alignItems: "center",
        padding: "56px 28px 40px", minHeight: "calc(100vh - 74px)",
      }}>
        <div className="fade-up">
          <span className="pill" style={{ marginBottom: 26 }}>
            <span className="dot dot-live" /> Now reading {sources.filter((s) => s.enabled !== false).length} open research sources
          </span>
          <h1 style={{ fontSize: "clamp(46px, 6.6vw, 88px)", marginBottom: 26, letterSpacing: "-0.04em" }}>
            See what<br />
            <span className="serif grad-text" style={{ fontSize: "1.12em", paddingRight: 8 }}>isn't there</span> yet.
          </h1>
          <p className="dim" style={{ fontSize: "clamp(17px, 1.6vw, 20px)", maxWidth: 540, marginBottom: 36 }}>
            Lacuna is the AI research partner that reads the open literature, maps the
            <span style={{ color: "var(--amber)" }}> gaps </span>
            between what's known, and carries you from a question to a testable hypothesis,
            an experiment design and a fundable draft.
          </p>
          <div className="row wrap" style={{ gap: 14 }}>
            <Link to="/auth?mode=signup" className="btn btn-primary btn-lg">
              Start exploring — free <span className="arrow">→</span>
            </Link>
            <a href="#loop" className="btn btn-ghost btn-lg">See how it works</a>
          </div>
          <div className="row wrap" style={{ gap: 18, marginTop: 34 }}>
            {["No account needed", "No API keys", "50 free credits"].map((t) => (
              <span key={t} className="mono dim" style={{ fontSize: 12.5, display: "inline-flex", alignItems: "center", gap: 7 }}>
                <span className="teal">✓</span>{t}
              </span>
            ))}
          </div>
        </div>

        <div style={{ position: "relative", height: "min(640px, 78vw)", minHeight: 380 }}>
          <Atlas />
          {/* floating callouts */}
          <div className="glass float hide-sm" style={{ position: "absolute", top: "12%", left: "-2%", padding: "12px 14px", width: 220 }}>
            <div className="row" style={{ gap: 8, marginBottom: 6 }}>
              <span className="dot dot-amber" /><span className="mono amber" style={{ fontSize: 11, letterSpacing: ".1em" }}>GAP DETECTED</span>
            </div>
            <div style={{ fontSize: 13.5, lineHeight: 1.4 }}>Robust training under extreme data scarcity</div>
            <div style={{ height: 4, borderRadius: 4, background: "rgba(255,255,255,.06)", marginTop: 10 }}>
              <div style={{ width: "72%", height: "100%", borderRadius: 4, background: "var(--amber)" }} />
            </div>
            <div className="mono faint" style={{ fontSize: 10.5, marginTop: 5 }}>confidence 72%</div>
          </div>
          <div className="glass float-2 hide-sm" style={{ position: "absolute", bottom: "14%", right: "-1%", padding: "12px 14px", width: 236 }}>
            <div className="mono" style={{ fontSize: 11, color: "#FF7EA8", letterSpacing: ".1em", marginBottom: 6 }}>HYPOTHESIS H₁</div>
            <div style={{ fontSize: 13.5, lineHeight: 1.4 }}>DRO retains ≥8pp worst-group accuracy below 20 examples/class.</div>
            <div className="row" style={{ gap: 6, marginTop: 10 }}>
              <span className="tag">testable</span><span className="tag tag-violet">novel 81%</span>
            </div>
          </div>
          <div className="glass float-3" style={{ position: "absolute", bottom: "2%", left: "4%", padding: "10px 12px" }}>
            <div className="row" style={{ gap: 6 }}>
              {sources.slice(0, 6).map((s) => (
                <span key={s.id} title={s.name} style={{ width: 8, height: 8, borderRadius: 8, background: colorFor(s.id), boxShadow: `0 0 10px ${colorFor(s.id)}` }} />
              ))}
              <span className="mono dim" style={{ fontSize: 11.5, marginLeft: 4 }}>128 papers · 6 sources · 3 gaps</span>
            </div>
          </div>
        </div>
      </section>

      {/* ================= SOURCE MARQUEE ================= */}
      <section aria-label="Open sources" style={{ borderTop: "1px solid var(--line)", borderBottom: "1px solid var(--line)", padding: "22px 0", overflow: "hidden", background: "rgba(11,16,32,.5)" }}>
        <div style={{ display: "flex", width: "max-content", animation: "marquee 38s linear infinite" }}>
          {[...sources, ...sources, ...sources, ...sources].map((s, i) => (
            <span key={i} className="row" style={{ gap: 10, padding: "0 34px", whiteSpace: "nowrap" }}>
              <SourceMark source={s} size={26} />
              <span style={{ fontFamily: "var(--font-display)", fontSize: 16, fontWeight: 500 }}>{s.name}</span>
              <span className="mono faint" style={{ fontSize: 12 }}>{s.coverage}</span>
            </span>
          ))}
        </div>
      </section>

      {/* ================= NOT A SEARCH ENGINE ================= */}
      <section className="section">
        <div className="container">
          <Reveal className="section-head">
            <span className="eyebrow">Why Lacuna</span>
            <h2>Search engines give you a list.<br /><span className="serif" style={{ color: "var(--teal)" }}>Lacuna gives you a map.</span></h2>
            <p>Ten blue links can't tell you what nobody has studied. Lacuna reads across the corpus to show where knowledge is dense, where it's contested, and where it simply stops.</p>
          </Reveal>
          <div className="grid-3">
            {[
              { t: "Federated discovery", c: "#6FB7FF", d: "One query fans out to seven open indexes. Results are merged, de-duplicated by DOI and ranked by how many sources agree.", art: <ArtFederate /> },
              { t: "Gap mapping", c: "#F5B642", d: "Papers become a constellation. Lacuna finds the voids between clusters and explains why each one matters.", art: <ArtGap /> },
              { t: "From gap to grant", c: "#8B7CFF", d: "Hypotheses, controlled designs, simulations and a cited draft — every step saved to your project, every cost quoted up front.", art: <ArtGrant /> },
            ].map((f, i) => (
              <Reveal key={f.t} delay={i * 120} className="card card-hover" style={{ padding: 0, overflow: "hidden" }}>
                <div style={{ height: 170, borderBottom: "1px solid var(--line)", background: `radial-gradient(260px 140px at 50% 60%, ${f.c}1f, transparent)`, display: "grid", placeItems: "center" }}>
                  {f.art}
                </div>
                <div style={{ padding: 24 }}>
                  <h3 style={{ fontSize: 22, marginBottom: 10 }}>{f.t}</h3>
                  <p className="dim" style={{ fontSize: 15, margin: 0 }}>{f.d}</p>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* ================= THE LOOP ================= */}
      <section id="loop" className="section" style={{ borderTop: "1px solid var(--line)" }}>
        <div className="container">
          <Reveal className="section-head">
            <span className="eyebrow">The research loop</span>
            <h2>One question, carried from literature to <span className="serif amber">a result you can trust.</span></h2>
          </Reveal>
          <Reveal><LoopOrbit /></Reveal>
        </div>
      </section>

      {/* ================= GAP MAP SHOWCASE ================= */}
      <section className="section" style={{ borderTop: "1px solid var(--line)" }}>
        <div className="container split-2" style={{ display: "grid", gridTemplateColumns: "0.85fr 1.15fr", gap: 48, alignItems: "center" }}>
          <Reveal>
            <span className="eyebrow" style={{ color: "var(--amber)" }}>The gap map</span>
            <h2 style={{ fontSize: "clamp(32px, 4.4vw, 52px)", margin: "16px 0 18px" }}>
              Where the literature <span className="serif amber">goes quiet.</span>
            </h2>
            <p className="dim" style={{ fontSize: 18, marginBottom: 28 }}>
              Every ingested paper becomes a point. Shared topics draw the lines. The amber
              voids are regimes the field assumes but hasn't measured — your best shot at
              a genuinely new result.
            </p>
            <div style={{ display: "grid", gap: 12 }}>
              {gapData.gaps.map((g, i) => (
                <div key={i} className="row" style={{ alignItems: "flex-start", gap: 14 }}>
                  <span className="mono amber" style={{ fontSize: 12, border: "1px dashed var(--amber)", borderRadius: 8, padding: "3px 8px", flex: "none" }}>
                    GAP {String.fromCharCode(65 + i)}
                  </span>
                  <span style={{ fontSize: 15 }}>{g.title}</span>
                </div>
              ))}
            </div>
            <div className="mono faint" style={{ fontSize: 12, marginTop: 22 }}>↳ try it: hover the map</div>
          </Reveal>
          <Reveal delay={150} className="card glow-border" style={{ padding: 18, borderRadius: "var(--r-lg)" }}>
            <div className="between" style={{ marginBottom: 12 }}>
              <span className="mono dim" style={{ fontSize: 12 }}>robustness-under-scarcity · 36 papers</span>
              <span className="tag tag-amber">2 gaps</span>
            </div>
            <GapMap data={gapData} height={400} />
          </Reveal>
        </div>
      </section>

      {/* ================= SOURCES ================= */}
      <section id="sources" className="section" style={{ borderTop: "1px solid var(--line)" }}>
        <div className="container">
          <Reveal className="section-head">
            <span className="eyebrow">Open by design</span>
            <h2>Built on the world's <span className="serif teal">open</span> research infrastructure.</h2>
            <p>No paywalled scraping, no black boxes. Lacuna queries public scholarly APIs, merges what they find, and tells you exactly where every paper came from.</p>
          </Reveal>
          <div className="grid-4" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(250px, 1fr))" }}>
            {sources.map((s, i) => (
              <Reveal key={s.id} delay={(i % 4) * 80}>
                <a href={s.homepage} target="_blank" rel="noreferrer" className="card card-hover"
                   style={{ display: "block", height: "100%", padding: 22 }}>
                  <div className="between" style={{ marginBottom: 18 }}>
                    <SourceMark source={s} size={40} />
                    {s.needs_key ? <span className="tag tag-muted">optional key</span> : <span className="tag">no key</span>}
                  </div>
                  <h3 style={{ fontSize: 19, marginBottom: 4 }}>{s.name}</h3>
                  <div className="mono" style={{ fontSize: 12, color: colorFor(s.id), marginBottom: 10 }}>{s.coverage}</div>
                  <p className="dim" style={{ fontSize: 14, margin: 0 }}>{s.description}</p>
                </a>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* ================= OUTPUT MODE ================= */}
      <section id="output" className="section" style={{ borderTop: "1px solid var(--line)" }}>
        <div className="container split-2" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 56, alignItems: "center" }}>
          <Reveal style={{ position: "relative", minHeight: 440 }}>
            <div style={{ position: "absolute", inset: "30px 40px -10px -10px", borderRadius: 18, background: "#1A2340", transform: "rotate(-4deg)", border: "1px solid var(--line)" }} />
            <div style={{ position: "absolute", inset: "14px 20px 4px 4px", borderRadius: 18, background: "#222C4C", transform: "rotate(-1.8deg)", border: "1px solid var(--line)" }} />
            <div key={doc} className="fade-up" style={{
              position: "relative", background: "#F7F5EE", color: "#151A2B", borderRadius: 18,
              padding: "34px 34px 30px", boxShadow: "0 40px 90px -40px rgba(0,0,0,.9)", minHeight: 420,
            }}>
              <div className="between" style={{ marginBottom: 18 }}>
                <span className="mono" style={{ fontSize: 11, color: "#6B7390", letterSpacing: ".12em" }}>LACUNA · OUTPUT MODE</span>
                <span className="mono" style={{ fontSize: 11, color: "#14A592" }}>● cited from corpus</span>
              </div>
              <h3 style={{ fontFamily: "var(--font-serif)", fontWeight: 400, fontSize: 32, marginBottom: 18, letterSpacing: "-.01em" }}>{DOCS[doc].title}</h3>
              {DOCS[doc].body.map(([h, b]) => (
                <div key={h} style={{ marginBottom: 16 }}>
                  <div style={{ fontFamily: "var(--font-display)", fontWeight: 600, fontSize: 14, marginBottom: 4, color: "#0E6E62" }}>{h}</div>
                  <p style={{ fontSize: 14.5, lineHeight: 1.65, margin: 0, color: "#2A3150" }}>{b}</p>
                </div>
              ))}
              <div style={{ borderTop: "1px solid #E1DED3", marginTop: 18, paddingTop: 12, fontSize: 11.5, color: "#6B7390" }} className="mono">
                [1] Sagawa et al. 2020 · [2] Arjovsky et al. 2019 · [5] Wang et al. 2021
              </div>
            </div>
          </Reveal>
          <Reveal delay={120}>
            <span className="eyebrow" style={{ color: "#B3A9FF" }}>Output Mode</span>
            <h2 style={{ fontSize: "clamp(32px, 4.4vw, 52px)", margin: "16px 0 18px" }}>
              From gap to <span className="serif" style={{ color: "#B3A9FF" }}>fundable document</span> in one click.
            </h2>
            <p className="dim" style={{ fontSize: 18, marginBottom: 28 }}>
              Lacuna turns your project into the document you actually need to write — grounded
              in the papers you ingested, with references attached. Copy it or download as Markdown.
            </p>
            <div className="row wrap" style={{ gap: 10 }}>
              {Object.keys(DOCS).map((d) => (
                <button key={d} onClick={() => setDoc(d)} className={"btn btn-sm " + (doc === d ? "btn-primary" : "btn-ghost")}>{d}</button>
              ))}
            </div>
          </Reveal>
        </div>
      </section>

      {/* ================= SIMULATE ================= */}
      <section className="section" style={{ borderTop: "1px solid var(--line)" }}>
        <div className="container split-2" style={{ display: "grid", gridTemplateColumns: "1.1fr 0.9fr", gap: 48, alignItems: "center" }}>
          <Reveal className="card" style={{ padding: 22, borderRadius: "var(--r-lg)" }}>
            <div className="between" style={{ marginBottom: 10 }}>
              <span className="mono dim" style={{ fontSize: 12 }}>simulation · 6 conditions · 10 seeds</span>
              <span className="tag" style={{ color: "var(--ok)", borderColor: "rgba(91,228,155,.3)", background: "rgba(91,228,155,.08)" }}>supports H₁</span>
            </div>
            <SimChart data={DEMO_SIM} />
          </Reveal>
          <Reveal delay={120}>
            <span className="eyebrow" style={{ color: "var(--ok)" }}>Simulate first</span>
            <h2 style={{ fontSize: "clamp(32px, 4.4vw, 52px)", margin: "16px 0 18px" }}>
              Know if it's worth chasing <span className="serif" style={{ color: "var(--ok)" }}>before you spend the grant.</span>
            </h2>
            <p className="dim" style={{ fontSize: 18 }}>
              Run the dynamics of your experiment design, see whether the effect is big enough to
              detect, and get an honest caveat about what the simulation can't tell you.
            </p>
          </Reveal>
        </div>
      </section>

      {/* ================= STATS ================= */}
      <section style={{ borderTop: "1px solid var(--line)", borderBottom: "1px solid var(--line)", background: "rgba(11,16,32,.5)" }}>
        <div className="container grid-4" style={{ padding: "48px 28px" }}>
          {[[sources.length, "open sources, one query"], [8, "steps from question to draft"], [0, "API keys needed to try"], [50, "free credits to start"]].map(([n, l], i) => (
            <Reveal key={l} delay={i * 90} style={{ textAlign: "center" }}>
              <div style={{ fontFamily: "var(--font-display)", fontSize: "clamp(42px, 5vw, 64px)", fontWeight: 700, letterSpacing: "-.04em" }} className="grad-text">{n}</div>
              <div className="dim" style={{ fontSize: 14 }}>{l}</div>
            </Reveal>
          ))}
        </div>
      </section>

      {/* ================= PRICING ================= */}
      <section id="pricing" className="section">
        <div className="container">
          <Reveal className="section-head" style={{ marginInline: "auto", textAlign: "center" }}>
            <span className="eyebrow">Pricing</span>
            <h2>Pay for the thinking, <span className="serif teal">not the seat.</span></h2>
            <p style={{ marginInline: "auto" }}>Every action quotes its credit cost before you run it. Subscribe for a monthly allowance or top up when you need it.</p>
          </Reveal>
          <div className="grid-3" style={{ alignItems: "stretch", marginBottom: 26 }}>
            {pricing.plans.map((p, i) => {
              const featured = p.key === "researcher";
              return (
                <Reveal key={p.key} delay={i * 100} className={"card " + (featured ? "glow-border" : "")} style={{
                  padding: 30, display: "flex", flexDirection: "column", borderRadius: "var(--r-lg)",
                  background: featured ? "linear-gradient(180deg, rgba(53,224,196,.09), rgba(14,20,38,.8))" : undefined,
                  transform: featured ? "translateY(-8px)" : undefined,
                }}>
                  <div className="between" style={{ marginBottom: 14 }}>
                    <h3 style={{ fontSize: 22 }}>{p.name}</h3>
                    {featured && <span className="tag">most popular</span>}
                  </div>
                  <div className="row" style={{ alignItems: "baseline", gap: 6 }}>
                    <span style={{ fontFamily: "var(--font-display)", fontSize: 52, fontWeight: 700, letterSpacing: "-.04em" }}>${p.price_usd}</span>
                    <span className="dim mono" style={{ fontSize: 13 }}>/month</span>
                  </div>
                  <div className="mono teal" style={{ fontSize: 13, margin: "6px 0 16px" }}>{p.monthly_credits.toLocaleString()} credits / month</div>
                  <p className="dim" style={{ fontSize: 15, flex: 1 }}>{p.blurb}</p>
                  <Link to="/auth?mode=signup" className={"btn " + (featured ? "btn-primary" : "btn-ghost")} style={{ width: "100%", marginTop: 8 }}>
                    {p.price_usd === 0 ? "Start free" : `Choose ${p.name}`} <span className="arrow">→</span>
                  </Link>
                </Reveal>
              );
            })}
          </div>
          <Reveal className="card" style={{ background: "rgba(6,9,18,.6)", padding: "22px 26px" }}>
            <div className="between wrap" style={{ gap: 24 }}>
              <span className="mono dim" style={{ fontSize: 12, letterSpacing: ".14em" }}>WHAT CREDITS BUY</span>
              {pricing.examples.map((e) => (
                <div key={e.label} className="row" style={{ gap: 12 }}>
                  <span style={{ fontFamily: "var(--font-display)", fontSize: 28, fontWeight: 700 }} className="teal">{e.credits}</span>
                  <span className="dim" style={{ fontSize: 14 }}>{e.label}</span>
                </div>
              ))}
            </div>
          </Reveal>
        </div>
      </section>

      {/* ================= FAQ ================= */}
      <section id="faq" className="section" style={{ borderTop: "1px solid var(--line)" }}>
        <div className="container split-2" style={{ display: "grid", gridTemplateColumns: "0.7fr 1.3fr", gap: 56 }}>
          <Reveal>
            <span className="eyebrow">FAQ</span>
            <h2 style={{ fontSize: "clamp(32px, 4vw, 48px)", marginTop: 16 }}>Questions, <span className="serif teal">answered.</span></h2>
          </Reveal>
          <Reveal delay={100}>
            {FAQ.map(([q, a], i) => (
              <details key={q} className="faq" open={i === 0}>
                <summary>{q}</summary>
                <p>{a}</p>
              </details>
            ))}
          </Reveal>
        </div>
      </section>

      {/* ================= CTA ================= */}
      <section className="section" style={{ paddingTop: 40 }}>
        <div className="container">
          <Reveal className="glow-border" style={{
            position: "relative", overflow: "hidden", borderRadius: "var(--r-xl)", padding: "clamp(40px, 7vw, 84px)",
            background: "radial-gradient(600px 300px at 80% 0%, rgba(53,224,196,.16), transparent), radial-gradient(500px 300px at 10% 100%, rgba(245,182,66,.12), transparent), #0B1020",
            textAlign: "center",
          }}>
            <div aria-hidden="true" style={{ position: "absolute", right: -120, top: -120, width: 420, height: 420, opacity: 0.5, pointerEvents: "none" }}>
              <Atlas density={180} />
            </div>
            <h2 style={{ position: "relative", fontSize: "clamp(36px, 5.5vw, 68px)", marginBottom: 18, letterSpacing: "-.035em" }}>
              Your next result is<br /><span className="serif grad-text">hiding in a gap.</span>
            </h2>
            <p className="dim" style={{ position: "relative", fontSize: 18, maxWidth: 520, margin: "0 auto 32px" }}>
              Bring a question. Lacuna will show you where the literature goes quiet — in minutes, for free.
            </p>
            <Link to="/auth?mode=signup" className="btn btn-primary btn-lg" style={{ position: "relative" }}>
              Find your gap <span className="arrow">→</span>
            </Link>
          </Reveal>
        </div>
      </section>

      <Footer />
    </>
  );
}

/* ---------- small feature illustrations ---------- */
function ArtFederate() {
  const cs = ["#6FB7FF", "#8B7CFF", "#F5B642", "#5BE49B", "#FF7EA8", "#35E0C4"];
  return (
    <svg width="240" height="130" viewBox="0 0 240 130" aria-hidden="true">
      {cs.map((c, i) => {
        const y = 12 + i * 21;
        return (
          <g key={i}>
            <rect x="8" y={y - 7} width="44" height="14" rx="7" fill={`${c}22`} stroke={`${c}88`} />
            <path d={`M52 ${y} C 110 ${y}, 120 65, 168 65`} stroke={c} strokeOpacity=".55" fill="none" strokeDasharray="4 4">
              <animate attributeName="stroke-dashoffset" from="16" to="0" dur="1s" repeatCount="indefinite" />
            </path>
          </g>
        );
      })}
      <rect x="168" y="38" width="64" height="54" rx="10" fill="#10172B" stroke="#35E0C4" />
      {[0, 1, 2].map((l) => <rect key={l} x="178" y={50 + l * 11} width={l ? 34 : 44} height="4" rx="2" fill={l ? "#5D6A8E" : "#35E0C4"} />)}
    </svg>
  );
}
function ArtGap() {
  const pts = [[30, 30], [50, 22], [44, 48], [22, 56], [64, 40], [180, 26], [200, 44], [214, 22], [190, 64], [60, 100], [40, 112], [78, 108], [196, 104], [214, 92], [176, 112]];
  return (
    <svg width="240" height="130" viewBox="0 0 240 130" aria-hidden="true">
      <circle cx="122" cy="66" r="44" fill="#F5B642" opacity=".12" />
      <circle cx="122" cy="66" r="24" fill="none" stroke="#F5B642" strokeDasharray="3 5">
        <animateTransform attributeName="transform" type="rotate" from="0 122 66" to="360 122 66" dur="20s" repeatCount="indefinite" />
      </circle>
      <circle cx="122" cy="66" r="3" fill="#FFD98A" />
      {pts.map(([x, y], i) => <circle key={i} cx={x} cy={y} r="4" fill={i < 5 ? "#35E0C4" : i < 9 ? "#6FB7FF" : i < 12 ? "#8B7CFF" : "#FF7EA8"} />)}
      <path d="M30 30 L50 22 L64 40 L44 48 L22 56 M180 26 L214 22 L200 44 L190 64 M60 100 L40 112 L78 108 M196 104 L214 92 L176 112" stroke="#9AA6C6" strokeOpacity=".3" fill="none" />
    </svg>
  );
}
function ArtGrant() {
  return (
    <svg width="240" height="130" viewBox="0 0 240 130" aria-hidden="true">
      {[["#F5B642", "gap"], ["#FF7EA8", "H₁"], ["#35E0C4", "design"], ["#5BE49B", "sim"]].map(([c, l], i) => (
        <g key={l}>
          <circle cx={22 + i * 44} cy="65" r="15" fill="#10172B" stroke={c} />
          <text x={22 + i * 44} y="69" textAnchor="middle" style={{ fontFamily: "var(--font-mono)", fontSize: 9, fill: c }}>{l}</text>
          {i < 3 && <line x1={37 + i * 44} y1="65" x2={51 + i * 44} y2="65" stroke="#5D6A8E" />}
        </g>
      ))}
      <line x1="173" y1="65" x2="186" y2="65" stroke="#5D6A8E" />
      <rect x="188" y="28" width="46" height="74" rx="5" fill="#F7F5EE" />
      {[0, 1, 2, 3, 4].map((l) => <rect key={l} x="196" y={40 + l * 11} width={l ? 30 : 22} height="3.5" rx="1.5" fill={l ? "#9AA6C6" : "#151A2B"} />)}
    </svg>
  );
}
