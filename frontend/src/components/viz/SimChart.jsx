/**
 * Simulation chart. Renders the two synthetic series (standard vs robust) from
 * the backend's simulation payload as an SVG line plot with a plotter aesthetic.
 */
export default function SimChart({ data }) {
  if (!data?.series?.length) return null;
  const series = data.series;
  const W = 640, H = 320, pad = 46;

  const xs = series.map((d) => d.x);
  const ys = series.flatMap((d) => [d.standard, d.robust]);
  const xMin = Math.min(...xs), xMax = Math.max(...xs);
  const yMin = Math.min(...ys, 0), yMax = Math.max(...ys, 1);

  const px = (x) => pad + ((x - xMin) / (xMax - xMin || 1)) * (W - pad * 2);
  const py = (y) => H - pad - ((y - yMin) / (yMax - yMin || 1)) * (H - pad * 2);

  const path = (key) =>
    series
      .slice()
      .sort((a, b) => a.x - b.x)
      .map((d, i) => `${i ? "L" : "M"} ${px(d.x).toFixed(1)} ${py(d[key]).toFixed(1)}`)
      .join(" ");

  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => yMin + f * (yMax - yMin));

  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img"
           aria-label="Simulation results" style={{ display: "block" }}>
        {ticks.map((v, i) => (
          <g key={i}>
            <line x1={pad} y1={py(v)} x2={W - pad} y2={py(v)}
                  stroke="rgba(140,165,220,0.10)" />
            <text x={pad - 8} y={py(v) + 4} textAnchor="end"
                  style={{ fontFamily: "var(--font-mono)", fontSize: 10, fill: "var(--ink-faint)" }}>
              {v.toFixed(2)}
            </text>
          </g>
        ))}
        {series.map((d, i) => (
          <text key={i} x={px(d.x)} y={H - pad + 16} textAnchor="middle"
                style={{ fontFamily: "var(--font-mono)", fontSize: 10, fill: "var(--ink-faint)" }}>
            {d.x}
          </text>
        ))}

        <path d={path("standard")} fill="none" stroke="#F5B642" strokeWidth="2.5" />
        <path d={path("robust")} fill="none" stroke="#35E0C4" strokeWidth="2.5" />

        {series.map((d, i) => (
          <g key={"pt" + i}>
            <circle cx={px(d.x)} cy={py(d.standard)} r="3" fill="#F5B642" />
            <circle cx={px(d.x)} cy={py(d.robust)} r="3" fill="#35E0C4" />
          </g>
        ))}

        <text x={W / 2} y={H - 6} textAnchor="middle"
              style={{ fontFamily: "var(--font-mono)", fontSize: 11, fill: "var(--ink-dim)" }}>
          {data.x_label}
        </text>
      </svg>

      <div style={{ display: "flex", gap: 18, marginTop: 4 }}>
        <Legend color="#35E0C4" label="robust objective" />
        <Legend color="#F5B642" label="standard objective" />
      </div>
    </div>
  );
}

function Legend({ color, label }) {
  return (
    <span className="mono" style={{ fontSize: 12, color: "var(--ink-dim)",
          display: "inline-flex", alignItems: "center", gap: 7 }}>
      <span style={{ width: 16, height: 3, background: color, borderRadius: 3 }} />
      {label}
    </span>
  );
}
