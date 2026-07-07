import { Link } from "react-router-dom";
import { useEffect, useState } from "react";
import Nav from "../components/Nav";
import Logo from "../components/Logo";
import Constellation from "../components/viz/Constellation";
import { api } from "../api/client";

const LOOP = [
  { k: "Discover", d: "Sweep arXiv and the open web for the work that actually bears on your question — not ten blue links, a working corpus." },
  { k: "Map the gaps", d: "See the field as a constellation. The partner flags the whitespace: the regimes everyone assumes but nobody measured." },
  { k: "Hypothesize", d: "Turn each gap into a falsifiable claim with a rationale you can defend to a reviewer." },
  { k: "Design", d: "Get a controlled experiment: variables, conditions, controls, sample size, and the confounds to watch." },
  { k: "Simulate", d: "Run the dynamics before you spend a grant. See whether the effect is even worth chasing." },
  { k: "Explain", d: "A plain-language synthesis of what held up, what didn't, and the honest confidence level." },
];

const FALLBACK = {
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

export default function Landing() {
  const [pricing, setPricing] = useState(FALLBACK);
  useEffect(() => {
    api.pricing().then(setPricing).catch(() => {});
  }, []);

  return (
    <>
      <Nav />

      {/* ---------- Hero ---------- */}
      <section className="container split-2" style={{
        display: "grid", gridTemplateColumns: "1.05fr 0.95fr", gap: 40,
        alignItems: "center", padding: "76px 28px 84px", minHeight: "72vh",
      }}>
        <div>
          <div className="eyebrow" style={{ marginBottom: 22 }}>The AI research partner</div>
          <h1 style={{ fontSize: "clamp(40px, 5.6vw, 68px)", marginBottom: 22 }}>
            Not a search engine.<br />
            A partner that sees<br />
            <span style={{ color: "var(--amber)" }}>what isn't there yet.</span>
          </h1>
          <p className="dim" style={{ fontSize: 19, maxWidth: 520, marginBottom: 34 }}>
            Lacuna reads the literature the way you wish you had time to — then shows you
            the gaps between what's known, turns them into testable hypotheses, designs
            the experiment, and simulates the result before you touch a pipette.
          </p>
          <div style={{ display: "flex", gap: 14, flexWrap: "wrap" }}>
            <Link to="/auth?mode=signup" className="btn btn-primary" style={{ padding: "14px 24px", fontSize: 16 }}>
              Start with 50 free credits →
            </Link>
            <a href="#loop" className="btn btn-ghost" style={{ padding: "14px 24px", fontSize: 16 }}>
              See how it works
            </a>
          </div>
          <div className="mono" style={{ marginTop: 22, fontSize: 12, color: "var(--ink-faint)" }}>
            arXiv · Semantic Scholar · open web — pay only for the work you run
          </div>
        </div>

        <div style={{
          position: "relative", height: 480, borderRadius: "var(--r-lg)",
          border: "1px solid var(--line)", overflow: "hidden",
          background: "linear-gradient(160deg, rgba(27,35,64,0.6), rgba(10,14,26,0.6))",
        }}>
          <Constellation />
          <div style={{
            position: "absolute", left: 20, bottom: 18, right: 20,
            display: "flex", justifyContent: "space-between", alignItems: "flex-end",
          }}>
            <span className="pill" style={{ background: "rgba(10,14,26,0.7)" }}>
              <span style={{ width: 7, height: 7, borderRadius: 7, background: "var(--amber)" }} />
              gap detected
            </span>
            <span className="mono" style={{ fontSize: 11, color: "var(--ink-faint)" }}>
              46 papers · 2 open regions
            </span>
          </div>
        </div>
      </section>

      {/* ---------- The loop ---------- */}
      <section id="loop" style={{ borderTop: "1px solid var(--line)", padding: "72px 0" }}>
        <div className="container">
          <div className="eyebrow" style={{ marginBottom: 14 }}>The loop</div>
          <h2 style={{ fontSize: "clamp(28px, 4vw, 42px)", maxWidth: 720, marginBottom: 46 }}>
            One question, carried all the way from literature to a result you can trust.
          </h2>
          <div style={{
            display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 18,
          }}>
            {LOOP.map((s, i) => (
              <div key={s.k} className="card" style={{ position: "relative" }}>
                <div className="mono" style={{ fontSize: 12, color: "var(--teal)", marginBottom: 14 }}>
                  {String(i + 1).padStart(2, "0")} / 06
                </div>
                <h3 style={{ fontSize: 21, marginBottom: 9 }}>{s.k}</h3>
                <p className="dim" style={{ fontSize: 14.5, margin: 0 }}>{s.d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ---------- Pricing ---------- */}
      <section id="pricing" style={{ borderTop: "1px solid var(--line)", padding: "72px 0" }}>
        <div className="container">
          <div className="eyebrow" style={{ marginBottom: 14 }}>Pricing</div>
          <h2 style={{ fontSize: "clamp(28px, 4vw, 42px)", maxWidth: 640, marginBottom: 10 }}>
            You buy credits. Every action quotes its cost before you run it.
          </h2>
          <p className="dim" style={{ maxWidth: 560, marginBottom: 40 }}>
            No metered surprises. Ingesting a paper, mapping gaps, running a simulation —
            each has a fixed, visible price. Subscribe for a monthly allowance, or top up
            when you need it.
          </p>

          <div style={{
            display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
            gap: 18, marginBottom: 34,
          }}>
            {pricing.plans.map((p) => {
              const featured = p.key === "researcher";
              return (
                <div key={p.key} className="card" style={{
                  borderColor: featured ? "var(--teal)" : "var(--line)",
                  background: featured ? "linear-gradient(180deg, rgba(53,224,196,0.06), var(--bg-2))" : "var(--bg-2)",
                }}>
                  {featured && (
                    <span className="tag" style={{ marginBottom: 14, display: "inline-block" }}>
                      most researchers
                    </span>
                  )}
                  <h3 style={{ fontSize: 22, marginBottom: 4 }}>{p.name}</h3>
                  <div style={{ display: "flex", alignItems: "baseline", gap: 6, margin: "10px 0 4px" }}>
                    <span style={{ fontFamily: "var(--font-display)", fontSize: 40, fontWeight: 700 }}>
                      ${p.price_usd}
                    </span>
                    <span className="dim mono" style={{ fontSize: 13 }}>/mo</span>
                  </div>
                  <div className="mono" style={{ fontSize: 13, color: "var(--teal)", marginBottom: 14 }}>
                    {p.monthly_credits.toLocaleString()} credits / month
                  </div>
                  <p className="dim" style={{ fontSize: 14, minHeight: 42 }}>{p.blurb}</p>
                  <Link to="/auth?mode=signup"
                        className={"btn " + (featured ? "btn-primary" : "btn-ghost")}
                        style={{ width: "100%", justifyContent: "center", marginTop: 8 }}>
                    {p.price_usd === 0 ? "Start free" : `Choose ${p.name}`}
                  </Link>
                </div>
              );
            })}
          </div>

          <div className="card" style={{ background: "var(--bg-inset)" }}>
            <div className="mono" style={{ fontSize: 12, color: "var(--ink-dim)", marginBottom: 14 }}>
              WHAT CREDITS BUY
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 24 }}>
              {pricing.examples.map((e) => (
                <div key={e.label}>
                  <div style={{ fontFamily: "var(--font-display)", fontSize: 26, fontWeight: 700, color: "var(--teal)" }}>
                    {e.credits}
                  </div>
                  <div className="dim" style={{ fontSize: 13.5 }}>{e.label}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ---------- Footer ---------- */}
      <footer style={{ borderTop: "1px solid var(--line)", padding: "40px 0" }}>
        <div className="container" style={{
          display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 16,
        }}>
          <Logo />
          <span className="mono dim" style={{ fontSize: 12 }}>
            lacuna — the space where the next result lives
          </span>
        </div>
      </footer>
    </>
  );
}
