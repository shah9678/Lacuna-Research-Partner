import { Link } from "react-router-dom";
import { useEffect, useState } from "react";
import Nav from "../components/Nav";
import StaticGapMap from "../components/viz/StaticGapMap";
import { SectionHead } from "../components/ui";
import { api } from "../api/client";

/**
 * The landing page shows the product's output, not prose about it.
 *
 * An earlier version animated the whole pipeline on a canvas. It looked good
 * and it made the page lag badly — a density grid re-solved against every paper
 * on every frame, plus a full-surface blur, on two routes. `StaticGapMap` shows
 * the same finished result as plain SVG computed once, at zero runtime cost.
 *
 * The "Limits" section is deliberate positioning, not modesty. Every competitor
 * in this category oversells; a researcher who reads an honest limitation list
 * on the marketing page has already been given a reason to trust the numbers.
 */

const PIPELINE = [
  { n: "01", kind: "computed", title: "Assemble a real corpus",
    body: "arXiv, OpenAlex and PubMed searched at once and deduplicated by DOI and title. Open-access full text where it exists — limitations sections are where authors write down what they could not do." },
  { n: "02", kind: "computed", title: "Measure the density",
    body: "Papers embedded, projected with classical MDS, turned into a density field. The map reports its own projection fidelity, so you know how literally to read it." },
  { n: "03", kind: "computed", title: "Test every hole",
    body: "Each empty region is raced against 99 simulations of a randomly scattered field the same size. Only regions emptier than chance survive, each with a p-value." },
  { n: "04", kind: "interpreted", title: "Read what borders it",
    body: "For a void that survives, Claude reads the papers around it and explains what is missing — and whether it is missing because the question is open or because it was tried and never published." },
  { n: "05", kind: "computed", title: "Size the study",
    body: "Exact power analysis: how many subjects you need, what your budget actually buys, and the smallest effect it could detect. Free, unlimited, and willing to tell you not to run it." },
  { n: "06", kind: "interpreted", title: "Draft the document",
    body: "Specific Aims, Related Work or a preregistration — every citation resolved to a paper in your corpus, with a checklist of what you must verify before submitting." },
];

const LIMITS = [
  ["It cannot tell you a discovery is waiting in a gap.",
   "Publication density says where people published, not where truth is. A significant void means the hole is unlikely to be a sampling accident. It might still be empty because the idea does not work."],
  ["It does not simulate results.",
   "An earlier version of this product did — it generated plausible data that confirmed whatever hypothesis you gave it. That feature is deleted, not improved. Power analysis took its place."],
  ["It tells you what it could not have seen.",
   "Every map reports its detection limit: the smallest void your corpus could have resolved. “We found nothing” and “anything here is too small to see” are different answers, and you get told which one you have."],
  ["A gap can close when you widen the search.",
   "Sparsity is a property of the corpus you assembled. The map measures your search as much as it measures the field, and says so on every result."],
];

const PROOF = [
  { k: "0.05", v: "measured type-I error", d: "against its own null, at nominal α = 0.05" },
  { k: "7/7", v: "power values match R's pwr", d: "cross-checked in the test suite" },
  { k: "250M+", v: "works searchable", d: "arXiv · OpenAlex · PubMed, every field" },
  { k: "$0", v: "power analysis, forever", d: "pure arithmetic; charging would be rent" },
];

export default function Landing() {
  const [pricing, setPricing] = useState(null);
  useEffect(() => { api.pricing().then(setPricing).catch(() => {}); }, []);

  return (
    <>
      <Nav />

      {/* ---------------------------------------------------------- hero -- */}
      <section className="container" style={{ padding: "var(--s16) 0 var(--s20)" }}>
        <div className="grid stack-md" style={{
          gridTemplateColumns: "1.02fr 1fr", gap: "var(--s10)", alignItems: "center",
        }}>
          <div className="fade-up">
            <div className="pill" style={{ marginBottom: "var(--s5)", borderColor: "var(--teal-edge)" }}>
              <span className="dot pulse-dot" style={{ background: "var(--teal)" }} />
              <span style={{ color: "var(--teal)", fontSize: "var(--t-sm)" }}>
                Computed gap analysis
              </span>
            </div>

            <h1 className="h-hero" style={{ marginBottom: "var(--s5)" }}>
              Find where nobody<br />has published.<br />
              <span style={{ color: "var(--amber)" }}>Then find out if<br />that means anything.</span>
            </h1>

            <p className="dim" style={{ fontSize: "var(--t-lg)", maxWidth: 520, marginBottom: "var(--s4)" }}>
              Lacuna measures publication density across a corpus you assemble and races
              every empty region against a randomly-scattered null. You get the holes that
              are emptier than chance — with a p-value — and nothing else.
            </p>

            {/* Monospace does not reflow, so a hard <br /> here pressed the line
                against the right edge at 390px. Let it wrap and let the size
                scale with the viewport instead. */}
            <p className="mono" style={{
              fontSize: "clamp(11px, 2.9vw, var(--t-sm))", color: "var(--teal)",
              marginBottom: "var(--s8)", paddingLeft: 12,
              borderLeft: "2px solid var(--teal-edge)", maxWidth: 460,
            }}>
              Most corpora have fewer real gaps than you expect. That is the useful part.
            </p>

            <div className="row wrap gap3">
              <Link to="/auth?mode=signup" className="btn btn-primary btn-lg">
                Start free — 200 credits
                <span aria-hidden="true">→</span>
              </Link>
              <a href="#method" className="btn btn-ghost btn-lg">See the method</a>
            </div>

            <div className="mono faint" style={{ marginTop: "var(--s5)", fontSize: "var(--t-xs)" }}>
              No card. Power analysis free forever.
            </div>
          </div>

          <div className="fade-up" style={{ animationDelay: "120ms" }}>
            <StaticGapMap height={480} />
            <div className="mono faint" style={{
              fontSize: "var(--t-xs)", marginTop: 10, textAlign: "center",
            }}>
              illustration — your map is computed from your own corpus
            </div>
          </div>
        </div>
      </section>

      {/* --------------------------------------------------------- proof -- */}
      <section style={{ borderBlock: "1px solid var(--line)", background: "var(--bg-1)" }}>
        <div className="container" style={{ padding: "var(--s8) 0" }}>
          <div className="grid auto-fit-sm stagger">
            {PROOF.map((p) => (
              <div key={p.v}>
                <div className="display tnum" style={{
                  fontSize: 30, fontWeight: 650, color: "var(--teal)", lineHeight: 1,
                }}>
                  {p.k}
                </div>
                <div style={{ fontSize: "var(--t-base)", marginTop: 6, fontWeight: 500 }}>{p.v}</div>
                <div className="mono faint" style={{ fontSize: "var(--t-xs)", marginTop: 3 }}>{p.d}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ------------------------------------------------ the distinction -- */}
      <section className="container" style={{ padding: "var(--s16) 0" }}>
        <div className="grid stack-md" style={{ gridTemplateColumns: "1fr 1fr", gap: "var(--s8)" }}>
          <div className="card" style={{ borderColor: "var(--teal-edge)", background:
            "linear-gradient(165deg, var(--teal-wash), var(--bg-1) 55%)" }}>
            <div className="row gap2" style={{ marginBottom: "var(--s4)" }}>
              <span className="tag tag-teal">computed</span>
              <span className="mono faint" style={{ fontSize: "var(--t-xs)" }}>no key required</span>
            </div>
            <h3 style={{ fontSize: "var(--t-xl)", marginBottom: 10 }}>
              Density, geometry, significance, power
            </h3>
            <p className="dim" style={{ fontSize: "var(--t-base)" }}>
              Deterministic and reproducible. Same corpus, same answer, every time. You can
              check the power analysis against G*Power and the projection against any MDS
              implementation. This is the part you are allowed to trust before you trust us.
            </p>
          </div>

          <div className="card">
            <div className="row gap2" style={{ marginBottom: "var(--s4)" }}>
              <span className="tag tag-quiet">interpreted</span>
              <span className="mono faint" style={{ fontSize: "var(--t-xs)" }}>metered on tokens</span>
            </div>
            <h3 style={{ fontSize: "var(--t-xl)", marginBottom: 10 }}>
              What the papers around a void actually say
            </h3>
            <p className="dim" style={{ fontSize: "var(--t-base)" }}>
              Claude is never asked <em>where</em> the gaps are — it cannot know, and asked
              anyway it answers fluently and wrongly. It gets the voids the measurement
              found and the papers bordering them, and explains what is missing. Every
              citation resolves to a paper in your corpus.
            </p>
          </div>
        </div>
      </section>

      {/* -------------------------------------------------------- method -- */}
      <section id="method" style={{ borderTop: "1px solid var(--line)", background: "var(--bg-1)" }}>
        <div className="container" style={{ padding: "var(--s16) 0" }}>
          <SectionHead
            eyebrow="The method"
            title="Six steps, and you can check every one."
          />
          <div className="grid auto-fit-lg stagger">
            {PIPELINE.map((s) => (
              <article key={s.n} className="card card-hover">
                <div className="between" style={{ marginBottom: "var(--s3)" }}>
                  <span className="mono" style={{
                    fontSize: "var(--t-xs)", color: "var(--teal)", letterSpacing: "0.1em",
                  }}>
                    {s.n}
                  </span>
                  <span className={`tag ${s.kind === "computed" ? "tag-teal" : "tag-quiet"}`}>
                    {s.kind}
                  </span>
                </div>
                <h3 style={{ fontSize: "var(--t-lg)", marginBottom: 8 }}>{s.title}</h3>
                <p className="dim" style={{ fontSize: "var(--t-base)" }}>{s.body}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* -------------------------------------------------------- limits -- */}
      <section className="container" style={{ padding: "var(--s16) 0" }}>
        <SectionHead
          eyebrow="Limits"
          title="What this will not do for you."
          sub="Every tool in this category oversells. Here is the honest version up front, because you will find these limits on day two anyway and it is cheaper for both of us if you find them now."
        />
        <div className="grid auto-fit-lg">
          {LIMITS.map(([q, a]) => (
            <div key={q} style={{ borderLeft: "2px solid var(--amber-edge)", paddingLeft: "var(--s4)" }}>
              <div style={{ fontSize: "var(--t-md)", fontWeight: 550, marginBottom: 7 }}>{q}</div>
              <p className="dim" style={{ fontSize: "var(--t-base)" }}>{a}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ------------------------------------------------------- pricing -- */}
      <section id="pricing" style={{ borderTop: "1px solid var(--line)", background: "var(--bg-1)" }}>
        <div className="container" style={{ padding: "var(--s16) 0" }}>
          <SectionHead
            eyebrow="Pricing"
            title="Reading is nearly free. Thinking is metered."
            sub="A bigger corpus makes a better map, so we do not tax it — ingestion costs a fraction of a credit per paper. Steps that call a language model bill the tokens they actually use, so the price tracks the work instead of guessing at it."
          />

          <div className="grid auto-fit stagger" style={{ marginBottom: "var(--s6)" }}>
            {(pricing?.plans ?? FALLBACK_PLANS).map((p) => {
              const featured = p.key === "researcher";
              return (
                <div key={p.key} className="card card-hover" style={{
                  borderColor: featured ? "var(--teal)" : "var(--line)",
                  background: featured
                    ? "linear-gradient(170deg, var(--teal-wash), var(--bg-1) 60%)"
                    : "var(--bg-1)",
                  position: "relative",
                }}>
                  {featured && (
                    <span className="tag tag-teal" style={{
                      position: "absolute", top: -10, left: "var(--s6)",
                      background: "var(--bg-1)",
                    }}>
                      most researchers
                    </span>
                  )}
                  <h3 style={{ fontSize: "var(--t-xl)" }}>{p.name}</h3>
                  <div className="row" style={{ alignItems: "baseline", gap: 6, margin: "12px 0 4px" }}>
                    <span className="display tnum" style={{ fontSize: 42, fontWeight: 700 }}>
                      ${p.price_usd}
                    </span>
                    <span className="mono faint" style={{ fontSize: "var(--t-sm)" }}>/mo</span>
                  </div>
                  <div className="mono tnum" style={{ fontSize: "var(--t-base)", color: "var(--teal)" }}>
                    {p.monthly_credits.toLocaleString()} credits / month
                  </div>
                  <div className="mono faint" style={{ fontSize: "var(--t-xs)", marginTop: 4, minHeight: 18 }}>
                    {p.seats > 1 ? `${p.seats} seats · ` : ""}
                    {p.rollover ? "unused credits roll over" : "resets monthly"}
                  </div>
                  <p className="dim" style={{
                    fontSize: "var(--t-base)", margin: "var(--s4) 0", minHeight: 46,
                  }}>
                    {p.blurb}
                  </p>
                  <ul className="stack gap2" style={{
                    margin: "0 0 var(--s5)", padding: 0, listStyle: "none",
                    fontSize: "var(--t-sm)", color: "var(--ink-dim)",
                  }}>
                    {(p.features ?? []).map((f) => (
                      <li key={f} className="row gap2" style={{ alignItems: "flex-start" }}>
                        <span style={{ color: "var(--teal)", marginTop: 1 }}>✓</span>
                        <span>{f}</span>
                      </li>
                    ))}
                  </ul>
                  <Link to="/auth?mode=signup"
                        className={`btn btn-block ${featured ? "btn-primary" : "btn-ghost"}`}>
                    {p.price_usd === 0 ? "Start free" : `Choose ${p.name}`}
                  </Link>
                </div>
              );
            })}
          </div>

          {pricing?.examples?.length > 0 && (
            <div className="grid auto-fit-sm">
              {pricing.examples.map((e) => (
                <div key={e.label} className="card card-inset" style={{ padding: "var(--s4)" }}>
                  <div style={{ fontSize: "var(--t-base)" }}>{e.label}</div>
                  <div className="mono tnum" style={{
                    fontSize: 20, color: e.credits === 0 ? "var(--teal)" : "var(--ink)", margin: "4px 0",
                  }}>
                    {e.credits === 0 ? "free" : `${e.credits} cr`}
                  </div>
                  <div className="mono faint" style={{ fontSize: "var(--t-xs)", lineHeight: 1.5 }}>
                    {e.detail}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* ---------------------------------------------------------- close -- */}
      <section className="container" style={{ padding: "var(--s20) 0", textAlign: "center" }}>
        <h2 className="h-sect" style={{ marginBottom: "var(--s4)" }}>
          Point it at a question you already know well.
        </h2>
        <p className="dim" style={{ maxWidth: 540, margin: "0 auto var(--s6)", fontSize: "var(--t-md)" }}>
          That is the honest way to evaluate this. If the map matches what you already know
          about your own field, the parts that surprise you are worth a look.
        </p>
        <Link to="/auth?mode=signup" className="btn btn-primary btn-lg">
          Start free <span aria-hidden="true">→</span>
        </Link>
      </section>

      <footer style={{ borderTop: "1px solid var(--line)" }}>
        <div className="container between wrap" style={{ padding: "var(--s6) var(--s6)", gap: "var(--s5)" }}>
          <p className="mono faint" style={{ fontSize: "var(--t-xs)", maxWidth: 640, lineHeight: 1.8 }}>
            Documents drafted here are your work, not ours. Funder policy on AI-assisted
            preparation varies by agency and changes often — check the current guidance for
            your call, and your institution's policy, before submitting anything.
          </p>
          <span className="mono faint" style={{ fontSize: "var(--t-xs)" }}>© Lacuna</span>
        </div>
      </footer>
    </>
  );
}

const FALLBACK_PLANS = [
  { key: "free", name: "Explorer", price_usd: 0, monthly_credits: 200, seats: 1,
    blurb: "Enough to map a real 40-paper corpus and run unlimited power analyses.", features: [] },
  { key: "researcher", name: "Researcher", price_usd: 39, monthly_credits: 3000, seats: 1,
    rollover: true, blurb: "For someone pushing on one hard question with grant money behind it.", features: [] },
  { key: "lab", name: "Lab", price_usd: 199, monthly_credits: 20000, seats: 5,
    rollover: true, blurb: "A shared corpus and a shared allowance for a group.", features: [] },
];
