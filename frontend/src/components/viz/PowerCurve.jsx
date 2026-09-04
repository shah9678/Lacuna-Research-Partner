/**
 * Statistical power against sample size.
 *
 * This replaces SimChart, which plotted two hardcoded exponential curves
 * labelled "standard" and "robust" and reported that the hypothesis was
 * supported — for every input, in every field, always.
 *
 * Nothing here is invented. The curve is exact noncentral-distribution power at
 * each n, the requirement marker is where that curve crosses the target, and
 * the affordable marker is what the stated budget actually buys. When those two
 * markers are far apart, the chart is telling the researcher not to run the
 * study, which is the whole point of showing it before the money is spent.
 */
const W = 660;
const H = 300;
const PAD_L = 52;
const PAD_R = 20;
const PAD_T = 18;
const PAD_B = 44;

export default function PowerCurve({ data }) {
  const curve = data?.curve || [];
  if (!curve.length) return null;

  const xs = curve.map((p) => p.n);
  const xMin = Math.min(...xs);
  const xMax = Math.max(...xs);
  const px = (n) => PAD_L + ((n - xMin) / (xMax - xMin || 1)) * (W - PAD_L - PAD_R);
  const py = (p) => H - PAD_B - p * (H - PAD_T - PAD_B);

  const path = curve
    .map((p, i) => `${i ? "L" : "M"} ${px(p.n).toFixed(1)} ${py(p.power).toFixed(1)}`)
    .join(" ");

  const target = data.target_power ?? 0.8;
  const required = data.required_n_enrolled ?? data.required_n;
  const affordable = data.affordable?.analysed_n;
  const feasible = data.feasible;

  const ticks = [0, 0.25, 0.5, 0.75, 1];

  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img"
           aria-label="Statistical power versus sample size" style={{ display: "block" }}>
        <rect x="1" y="1" width={W - 2} height={H - 2} fill="var(--bg-inset)"
              stroke="var(--line)" rx="10" />

        {ticks.map((v) => (
          <g key={v}>
            <line x1={PAD_L} y1={py(v)} x2={W - PAD_R} y2={py(v)}
                  stroke="rgba(140,165,220,0.10)" />
            <text x={PAD_L - 8} y={py(v) + 4} textAnchor="end"
                  style={{ fontFamily: "var(--font-mono)", fontSize: 10, fill: "var(--ink-faint)" }}>
              {(v * 100).toFixed(0)}%
            </text>
          </g>
        ))}

        {/* The power you asked for. */}
        <line x1={PAD_L} y1={py(target)} x2={W - PAD_R} y2={py(target)}
              stroke="var(--teal)" strokeDasharray="5 4" strokeWidth="1.2" />
        <text x={W - PAD_R} y={py(target) - 6} textAnchor="end"
              style={{ fontFamily: "var(--font-mono)", fontSize: 10, fill: "var(--teal)" }}>
          target {(target * 100).toFixed(0)}%
        </text>

        <path d={path} fill="none" stroke="var(--ink)" strokeWidth="2.5" />

        {required != null && required >= xMin && required <= xMax && (
          <Marker x={px(required)} label={`need ${required}`} color="var(--teal)" />
        )}
        {affordable != null && affordable >= xMin && affordable <= xMax && (
          <Marker x={px(affordable)}
                  label={`afford ${affordable}`}
                  color={feasible ? "var(--teal)" : "var(--amber)"}
                  dashed />
        )}

        {[xMin, Math.round((xMin + xMax) / 2), xMax].map((n) => (
          <text key={n} x={px(n)} y={H - PAD_B + 16} textAnchor="middle"
                style={{ fontFamily: "var(--font-mono)", fontSize: 10, fill: "var(--ink-faint)" }}>
            {n}
          </text>
        ))}
        <text x={(PAD_L + W - PAD_R) / 2} y={H - 8} textAnchor="middle"
              style={{ fontFamily: "var(--font-mono)", fontSize: 11, fill: "var(--ink-dim)" }}>
          sample size ({data.required_n_label || "per group"})
        </text>
      </svg>

      <Verdict data={data} />
    </div>
  );
}

function Marker({ x, label, color, dashed }) {
  return (
    <g>
      <line x1={x} y1={PAD_T} x2={x} y2={H - PAD_B} stroke={color} strokeWidth="1.4"
            strokeDasharray={dashed ? "4 3" : "none"} opacity="0.75" />
      <text x={x + 5} y={PAD_T + 11}
            style={{ fontFamily: "var(--font-mono)", fontSize: 10, fill: color }}>
        {label}
      </text>
    </g>
  );
}

function Verdict({ data }) {
  const feasible = data.feasible;
  const tone =
    feasible === true ? "var(--teal)" : feasible === false ? "var(--amber)" : "var(--ink-dim)";
  const affordable = data.affordable;

  return (
    <div style={{ marginTop: 14 }}>
      <div style={{
        padding: "12px 15px", borderRadius: "var(--r-sm)",
        background: feasible === false ? "rgba(245,182,66,0.07)" : "rgba(53,224,196,0.06)",
        border: `1px solid ${tone}33`, fontSize: 14, lineHeight: 1.6,
      }}>
        {data.verdict}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(140px,1fr))",
                    gap: 10, marginTop: 12 }}>
        <Stat label="required n" value={data.required_n ?? "—"}
              note={data.required_n_label} />
        {data.required_n_enrolled !== data.required_n && (
          <Stat label="enrol" value={data.required_n_enrolled ?? "—"}
                note={`${((data.attrition || 0) * 100).toFixed(0)}% attrition`} />
        )}
        <Stat label="effect size" value={data.effect_size?.value}
              note={data.effect_size?.metric} />
        <Stat label="alpha" value={data.alpha_adjusted}
              note={data.comparisons > 1 ? `${data.comparisons} comparisons` : "uncorrected"} />
        {affordable && (
          <>
            <Stat label="achieved power"
                  value={`${((affordable.achieved_power || 0) * 100).toFixed(0)}%`}
                  note={`at n=${affordable.analysed_n}`} />
            <Stat label="smallest detectable"
                  value={affordable.minimum_detectable_effect ?? "—"}
                  note="at your budget" />
          </>
        )}
      </div>

      {(data.assumptions || []).length > 0 && (
        <details style={{ marginTop: 12 }}>
          <summary className="mono" style={{ fontSize: 11, color: "var(--ink-faint)", cursor: "pointer" }}>
            assumptions this rests on
          </summary>
          <ul style={{ margin: "8px 0 0", paddingLeft: 18, fontSize: 12.5,
                       color: "var(--ink-dim)", lineHeight: 1.7 }}>
            {data.assumptions.map((a, i) => <li key={i}>{a}</li>)}
          </ul>
          <div className="mono" style={{ fontSize: 10.5, color: "var(--ink-faint)", marginTop: 8 }}>
            {data.method}
          </div>
        </details>
      )}
    </div>
  );
}

function Stat({ label, value, note }) {
  return (
    <div style={{ padding: "9px 11px", background: "var(--bg-inset)",
                  border: "1px solid var(--line)", borderRadius: "var(--r-sm)" }}>
      <div className="mono" style={{ fontSize: 10, color: "var(--ink-faint)" }}>{label}</div>
      <div style={{ fontFamily: "var(--font-display)", fontSize: 20, marginTop: 2 }}>{value}</div>
      {note && <div className="mono" style={{ fontSize: 10, color: "var(--ink-faint)" }}>{note}</div>}
    </div>
  );
}
