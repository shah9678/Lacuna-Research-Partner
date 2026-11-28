import { useState } from "react";

/**
 * Simulation chart: the two synthetic series (standard vs robust) from the
 * backend's simulation payload, with gradient areas and a hover readout.
 */
export default function SimChart({ data }) {
  const [hi, setHi] = useState(null);
  if (!data?.series?.length) return null;
  const series = data.series.slice().sort((a, b) => a.x - b.x);
  const W = 640, H = 320, padL = 48, padR = 18, padT = 18, padB = 44;

  const xs = series.map((d) => d.x);
  const ys = series.flatMap((d) => [d.standard, d.robust]);
  const xMin = Math.min(...xs), xMax = Math.max(...xs);
  const yMin = Math.min(...ys, 0), yMax = Math.max(...ys, 1);
  const px = (x) => padL + ((x - xMin) / (xMax - xMin || 1)) * (W - padL - padR);
  const py = (y) => H - padB - ((y - yMin) / (yMax - yMin || 1)) * (H - padT - padB);

  const line = (key) => series.map((d, i) => `${i ? "L" : "M"} ${px(d.x).toFixed(1)} ${py(d[key]).toFixed(1)}`).join(" ");
  const area = (key) => `${line(key)} L ${px(xMax)} ${py(yMin)} L ${px(xMin)} ${py(yMin)} Z`;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => yMin + f * (yMax - yMin));
  const cur = hi != null ? series[hi] : null;

  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Simulation results" style={{ display: "block" }}
           onMouseLeave={() => setHi(null)}>
        <defs>
          <linearGradient id="sc-r" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#35E0C4" stopOpacity=".32" /><stop offset="1" stopColor="#35E0C4" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="sc-s" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#F5B642" stopOpacity=".22" /><stop offset="1" stopColor="#F5B642" stopOpacity="0" />
          </linearGradient>
        </defs>
        {ticks.map((v, i) => (
          <g key={i}>
            <line x1={padL} y1={py(v)} x2={W - padR} y2={py(v)} stroke="rgba(150,175,230,.09)" strokeDasharray={i ? "3 4" : "0"} />
            <text x={padL - 10} y={py(v) + 4} textAnchor="end" style={{ fontFamily: "var(--font-mono)", fontSize: 10, fill: "#5D6A8E" }}>{v.toFixed(2)}</text>
          </g>
        ))}
        {series.map((d, i) => (
          <text key={i} x={px(d.x)} y={H - padB + 18} textAnchor="middle" style={{ fontFamily: "var(--font-mono)", fontSize: 10, fill: "#5D6A8E" }}>{d.x}</text>
        ))}

        <path d={area("standard")} fill="url(#sc-s)" />
        <path d={area("robust")} fill="url(#sc-r)" />
        <path d={line("standard")} fill="none" stroke="#F5B642" strokeWidth="2.5" strokeLinejoin="round" />
        <path d={line("robust")} fill="none" stroke="#35E0C4" strokeWidth="2.5" strokeLinejoin="round"
              style={{ filter: "drop-shadow(0 0 6px rgba(53,224,196,.5))" }} />

        {cur && <line x1={px(cur.x)} y1={padT} x2={px(cur.x)} y2={H - padB} stroke="rgba(238,242,255,.25)" strokeDasharray="3 3" />}
        {series.map((d, i) => (
          <g key={"pt" + i}>
            <circle cx={px(d.x)} cy={py(d.standard)} r={hi === i ? 5 : 3} fill="#F5B642" stroke="#070A14" strokeWidth="1.5" />
            <circle cx={px(d.x)} cy={py(d.robust)} r={hi === i ? 5 : 3} fill="#35E0C4" stroke="#070A14" strokeWidth="1.5" />
            <rect x={px(d.x) - 18} y={padT} width="36" height={H - padT - padB} fill="transparent" onMouseEnter={() => setHi(i)} />
          </g>
        ))}
        <text x={(W + padL) / 2} y={H - 6} textAnchor="middle" style={{ fontFamily: "var(--font-mono)", fontSize: 11, fill: "#9AA6C6" }}>{data.x_label}</text>
      </svg>

      <div className="between wrap" style={{ marginTop: 6, minHeight: 22 }}>
        <div className="row" style={{ gap: 18 }}>
          <Legend color="#35E0C4" label="robust objective" />
          <Legend color="#F5B642" label="standard objective" />
        </div>
        {cur && (
          <span className="mono dim" style={{ fontSize: 12 }}>
            x={cur.x} · <span className="teal">{cur.robust.toFixed(3)}</span> vs <span className="amber">{cur.standard.toFixed(3)}</span>
          </span>
        )}
      </div>
    </div>
  );
}

function Legend({ color, label }) {
  return (
    <span className="mono dim" style={{ fontSize: 12, display: "inline-flex", alignItems: "center", gap: 7 }}>
      <span style={{ width: 16, height: 3, background: color, borderRadius: 3 }} />{label}
    </span>
  );
}
