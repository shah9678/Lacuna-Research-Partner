import { useEffect, useState } from "react";

export const LOOP_STEPS = [
  { k: "Discover", c: "#6FB7FF", d: "Search seven open scholarly indexes at once — OpenAlex, Semantic Scholar, Crossref, Europe PMC, arXiv, DOAJ and CORE — merged and de-duplicated into one ranked list." },
  { k: "Ingest", c: "#8B7CFF", d: "Pick the papers that matter. Lacuna pulls titles, abstracts and topics into a working corpus attached to your question." },
  { k: "Map gaps", c: "#F5B642", d: "See the field as a constellation. Clusters show where work piles up; amber voids show the regimes nobody has measured." },
  { k: "Hypothesize", c: "#FF7EA8", d: "Every gap becomes a falsifiable claim with a rationale, a testability rating and a novelty score you can defend." },
  { k: "Design", c: "#35E0C4", d: "Get a controlled experiment: variables, conditions, controls, sample size, and the confounds to watch for." },
  { k: "Simulate", c: "#5BE49B", d: "Run the dynamics before you spend the grant. See whether the effect is even worth chasing." },
  { k: "Explain", c: "#FFD06B", d: "A plain-language synthesis of what held up, what didn't, and an honest confidence level." },
  { k: "Draft", c: "#B3A9FF", d: "Output Mode turns the project into a Specific Aims page, a Related Work section or a preregistration — cited from your corpus." },
];

export default function LoopOrbit() {
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const id = setInterval(() => setI((x) => (x + 1) % LOOP_STEPS.length), 3400);
    return () => clearInterval(id);
  }, [paused]);

  const S = 420, C = S / 2, R = 160;
  const step = LOOP_STEPS[i];

  return (
    <div className="grid-2" style={{ alignItems: "center", gap: 48 }}
         onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
      <div style={{ position: "relative", maxWidth: 460, width: "100%", margin: "0 auto" }}>
        <svg viewBox={`-50 -8 ${S + 100} ${S + 16}`} width="100%" role="group" aria-label="The research loop">
          <defs>
            <radialGradient id="lo-core">
              <stop offset="0" stopColor={step.c} stopOpacity="0.35" />
              <stop offset="1" stopColor={step.c} stopOpacity="0" />
            </radialGradient>
          </defs>
          <circle cx={C} cy={C} r={R} fill="none" stroke="rgba(150,175,230,.14)" />
          <circle cx={C} cy={C} r={R} fill="none" stroke={step.c} strokeWidth="2" strokeLinecap="round"
                  strokeDasharray={`${(2 * Math.PI * R * (i + 1)) / LOOP_STEPS.length} ${2 * Math.PI * R}`}
                  transform={`rotate(-90 ${C} ${C})`}
                  style={{ transition: "stroke-dasharray .8s var(--ease), stroke .5s" }} />
          <circle cx={C} cy={C} r={R - 34} fill="none" stroke="rgba(150,175,230,.07)" strokeDasharray="2 6" />
          <circle cx={C} cy={C} r="110" fill="url(#lo-core)" />

          {LOOP_STEPS.map((s, k) => {
            const a = (k / LOOP_STEPS.length) * Math.PI * 2 - Math.PI / 2;
            const x = C + Math.cos(a) * R, y = C + Math.sin(a) * R;
            const on = k === i, done = k < i;
            return (
              <g key={s.k} onClick={() => setI(k)} style={{ cursor: "pointer" }}
                 tabIndex={0} role="button" aria-label={s.k} aria-pressed={on}
                 onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && setI(k)}>
                <circle cx={x} cy={y} r={on ? 26 : 20} fill="#0B1020"
                        stroke={on || done ? s.c : "rgba(150,175,230,.25)"} strokeWidth={on ? 2 : 1}
                        style={{ transition: "r .3s var(--ease)", filter: on ? `drop-shadow(0 0 14px ${s.c})` : "none" }} />
                <text x={x} y={y + 4} textAnchor="middle"
                      style={{ fontFamily: "var(--font-mono)", fontSize: 12, fill: on || done ? s.c : "#5D6A8E" }}>
                  {String(k + 1).padStart(2, "0")}
                </text>
                <text x={C + Math.cos(a) * (R + 46)} y={C + Math.sin(a) * (R + 46) + 4} textAnchor="middle"
                      style={{ fontFamily: "var(--font-display)", fontSize: 12.5, fill: on ? "#EEF2FF" : "#7C88AA", fontWeight: on ? 600 : 400 }}>
                  {s.k}
                </text>
              </g>
            );
          })}

          <g transform={`translate(${C - 60} ${C - 46})`}>
            <StepArt k={step.k} c={step.c} />
          </g>
        </svg>
      </div>

      <div key={step.k} className="fade-up">
        <div className="mono" style={{ color: step.c, fontSize: 13, marginBottom: 12 }}>
          STEP {String(i + 1).padStart(2, "0")} / 08
        </div>
        <h3 style={{ fontSize: "clamp(30px, 3.6vw, 44px)", marginBottom: 16 }}>{step.k}</h3>
        <p className="dim" style={{ fontSize: 18, maxWidth: 480 }}>{step.d}</p>
        <div className="row wrap" style={{ gap: 8, marginTop: 24 }}>
          {LOOP_STEPS.map((s, k) => (
            <button key={s.k} onClick={() => setI(k)} aria-label={`Go to ${s.k}`}
                    style={{ width: k === i ? 28 : 8, height: 8, borderRadius: 8, border: 0, padding: 0, cursor: "pointer",
                             background: k === i ? s.c : "rgba(150,175,230,.22)", transition: "width .35s var(--ease)" }} />
          ))}
        </div>
      </div>
    </div>
  );
}

/** Tiny illustration per step, drawn in a 120×92 box. */
function StepArt({ k, c }) {
  const faint = "rgba(150,175,230,.35)";
  switch (k) {
    case "Discover":
      return (<g>
        {[0, 1, 2, 3, 4].map((j) => <circle key={j} cx={10 + j * 9} cy={20 + (j % 2) * 30} r="3.5" fill={["#6FB7FF", "#8B7CFF", "#F5B642", "#5BE49B", "#FF7EA8"][j]} />)}
        <path d="M 52 35 L 70 46" stroke={faint} strokeDasharray="2 3" />
        <circle cx="86" cy="46" r="18" fill="none" stroke={c} strokeWidth="2.5" />
        <line x1="99" y1="59" x2="112" y2="72" stroke={c} strokeWidth="3" strokeLinecap="round" />
      </g>);
    case "Ingest":
      return (<g>
        {[0, 1, 2].map((j) => (
          <g key={j} transform={`translate(${28 + j * 10} ${14 + j * 8})`}>
            <rect width="52" height="62" rx="5" fill="#10172B" stroke={j === 2 ? c : faint} />
            {[0, 1, 2, 3].map((l) => <rect key={l} x="8" y={12 + l * 10} width={l === 0 ? 30 : 36} height="3" rx="1.5" fill={j === 2 ? c : faint} opacity={l ? 0.5 : 1} />)}
          </g>))}
      </g>);
    case "Map gaps":
      return (<g>
        <circle cx="74" cy="44" r="22" fill={c} opacity=".18" />
        <circle cx="74" cy="44" r="12" fill="none" stroke={c} strokeDasharray="2 3" />
        {[[18, 20], [30, 12], [26, 34], [12, 48], [36, 62], [24, 74], [100, 18], [108, 34], [96, 76], [110, 66], [60, 82], [48, 10]].map(([x, y], j) =>
          <circle key={j} cx={x} cy={y} r="3" fill="#35E0C4" opacity=".85" />)}
        <path d="M18 20 L30 12 L26 34 L12 48 M36 62 L24 74 M100 18 L108 34 M96 76 L110 66" stroke="#35E0C4" strokeOpacity=".3" fill="none" />
      </g>);
    case "Hypothesize":
      return (<g>
        <rect x="6" y="14" width="108" height="64" rx="10" fill="#10172B" stroke={c} />
        <text x="18" y="38" style={{ fontFamily: "var(--font-serif)", fontStyle: "italic", fontSize: 18, fill: c }}>H₁</text>
        <rect x="44" y="28" width="58" height="4" rx="2" fill={faint} />
        <rect x="18" y="48" width="84" height="4" rx="2" fill={faint} opacity=".6" />
        <rect x="18" y="60" width="60" height="4" rx="2" fill={faint} opacity=".6" />
      </g>);
    case "Design":
      return (<g>
        {[0, 1, 2].map((r) => [0, 1, 2].map((col) => (
          <rect key={`${r}${col}`} x={14 + col * 32} y={10 + r * 26} width="28" height="22" rx="4"
                fill={col === 0 ? "#10172B" : r === 1 && col === 2 ? c : "#172038"} stroke={faint} opacity={r === 1 && col === 2 ? 0.9 : 1} />)))}
        <text x="28" y="25" textAnchor="middle" style={{ fontFamily: "var(--font-mono)", fontSize: 8, fill: "#9AA6C6" }}>ctrl</text>
      </g>);
    case "Simulate":
      return (<g>
        <line x1="10" y1="80" x2="114" y2="80" stroke={faint} />
        <line x1="10" y1="10" x2="10" y2="80" stroke={faint} />
        <path d="M10 70 C 40 66, 60 60, 112 54" stroke="#F5B642" strokeWidth="2.5" fill="none" />
        <path d="M10 70 C 40 60, 70 30, 112 16" stroke={c} strokeWidth="2.5" fill="none" strokeDasharray="160" strokeDashoffset="160" style={{ animation: "dash 1.4s var(--ease) forwards" }} />
      </g>);
    case "Explain":
      return (<g>
        <rect x="8" y="12" width="104" height="54" rx="12" fill="#10172B" stroke={c} />
        <path d="M30 66 L24 82 L44 66" fill="#10172B" stroke={c} />
        {[0, 1, 2].map((l) => <rect key={l} x="22" y={26 + l * 12} width={[76, 60, 40][l]} height="4" rx="2" fill={l === 0 ? c : faint} />)}
      </g>);
    default:
      return (<g>
        <rect x="26" y="2" width="68" height="88" rx="6" fill="#F5F3EC" />
        <rect x="36" y="14" width="40" height="5" rx="2" fill="#0B1020" />
        {[0, 1, 2, 3, 4, 5].map((l) => <rect key={l} x="36" y={28 + l * 9} width={l % 3 === 2 ? 32 : 48} height="3" rx="1.5" fill="#9AA6C6" />)}
        <circle cx="88" cy="82" r="11" fill={c} />
        <path d="M83 82 l4 4 l7 -8" stroke="#0B1020" strokeWidth="2" fill="none" />
      </g>);
  }
}
