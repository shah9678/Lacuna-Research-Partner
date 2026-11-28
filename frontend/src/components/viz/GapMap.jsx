import { useMemo, useState } from "react";

/**
 * Interactive gap map. Takes the backend's gap_analysis payload
 * ({graph:{nodes,edges}, clusters, gaps}) and renders papers as a graph with
 * cluster coloring. The emptiest regions of the plane are found geometrically
 * and drawn as amber "voids" labelled with the analysis' gap titles.
 */
export const CLUSTER_COLORS = ["#35E0C4", "#6FB7FF", "#8B7CFF", "#FF7EA8", "#5BE49B", "#FFD06B"];

function findVoids(nodes, count) {
  // sample a grid, keep points farthest from any node, suppress near-duplicates
  const cand = [];
  for (let gx = 0.1; gx <= 0.9; gx += 0.04) {
    for (let gy = 0.12; gy <= 0.88; gy += 0.04) {
      let d = Infinity;
      for (const n of nodes) d = Math.min(d, Math.hypot(n.x - gx, n.y - gy));
      cand.push({ x: gx, y: gy, d });
    }
  }
  cand.sort((a, b) => b.d - a.d);
  const out = [];
  for (const c of cand) {
    if (out.every((o) => Math.hypot(o.x - c.x, o.y - c.y) > Math.max(0.34, (o.d + c.d) * 1.1))) out.push(c);
    if (out.length >= count) break;
  }
  return out;
}

export default function GapMap({ data, height = 420, interactive = true, showLegend = true }) {
  const [hover, setHover] = useState(null);
  const [gapHover, setGapHover] = useState(null);

  const model = useMemo(() => {
    if (!data?.graph?.nodes?.length) return null;
    const raw = data.graph.nodes;
    // normalise into [0,1] in case the provider returns a wider range
    const xs = raw.map((n) => n.x), ys = raw.map((n) => n.y);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const nodes = raw.map((n) => ({
      ...n,
      x: 0.06 + ((n.x - x0) / (x1 - x0 || 1)) * 0.88,
      y: 0.08 + ((n.y - y0) / (y1 - y0 || 1)) * 0.84,
    }));
    const gaps = data.gaps || [];
    const voids = findVoids(nodes, Math.max(1, Math.min(3, gaps.length || 2)));
    return { nodes, voids, gaps };
  }, [data]);

  if (!model) return null;
  const { nodes, voids, gaps } = model;
  const edges = data.graph.edges || [];
  const W = 640, H = height, pad = 20;
  const px = (x) => pad + x * (W - pad * 2);
  const py = (y) => pad + y * (H - pad * 2);

  const clusterColor = {};
  (data.clusters || []).forEach((c, i) => { clusterColor[c.name] = CLUSTER_COLORS[i % CLUSTER_COLORS.length]; });
  const colorFor = (n) => clusterColor[n.cluster] || "#8CA0C8";
  const byId = Object.fromEntries(nodes.map((n) => [n.id, n]));
  const linked = hover ? new Set(edges.flatMap((e) => (e.source === hover.id ? [e.target] : e.target === hover.id ? [e.source] : []))) : null;

  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Knowledge gap map" style={{ display: "block" }}>
        <defs>
          <radialGradient id="gm-void">
            <stop offset="0" stopColor="#F5B642" stopOpacity="0.30" />
            <stop offset="0.6" stopColor="#F5B642" stopOpacity="0.07" />
            <stop offset="1" stopColor="#F5B642" stopOpacity="0" />
          </radialGradient>
          <pattern id="gm-grid" width="32" height="32" patternUnits="userSpaceOnUse">
            <path d="M32 0 L0 0 0 32" fill="none" stroke="rgba(150,175,230,.06)" />
          </pattern>
        </defs>
        <rect x="0.5" y="0.5" width={W - 1} height={H - 1} rx="14" fill="url(#gm-grid)" stroke="rgba(150,175,230,.12)" />

        {voids.map((v, i) => {
          const r = Math.min(110, Math.max(44, v.d * (W - pad * 2) * 0.75));
          const on = gapHover === i;
          return (
            <g key={"v" + i} onMouseEnter={() => interactive && setGapHover(i)} onMouseLeave={() => setGapHover(null)}
               style={{ cursor: interactive ? "help" : "default" }}>
              <circle cx={px(v.x)} cy={py(v.y)} r={r} fill="url(#gm-void)" />
              <circle cx={px(v.x)} cy={py(v.y)} r={r * 0.5} fill="none" stroke="#F5B642"
                      strokeOpacity={on ? 0.9 : 0.45} strokeDasharray="3 5">
                <animateTransform attributeName="transform" type="rotate"
                                  from={`0 ${px(v.x)} ${py(v.y)}`} to={`360 ${px(v.x)} ${py(v.y)}`} dur="40s" repeatCount="indefinite" />
              </circle>
              <circle cx={px(v.x)} cy={py(v.y)} r="3" fill="#FFD98A" />
              <text x={px(v.x)} y={py(v.y) - 10} textAnchor="middle"
                    style={{ fontFamily: "var(--font-mono)", fontSize: 10.5, fill: "#F5B642", letterSpacing: ".08em" }}>
                GAP {String.fromCharCode(65 + i)}
              </text>
            </g>
          );
        })}

        {edges.map((e, i) => {
          const a = byId[e.source], b = byId[e.target];
          if (!a || !b) return null;
          const hot = hover && (e.source === hover.id || e.target === hover.id);
          return (
            <line key={i} x1={px(a.x)} y1={py(a.y)} x2={px(b.x)} y2={py(b.y)}
                  stroke={hot ? colorFor(hover) : "rgba(53,224,196,.14)"} strokeWidth={hot ? 1.4 : 1}
                  opacity={hover && !hot ? 0.35 : 1} style={{ transition: "opacity .2s" }} />
          );
        })}

        {nodes.map((n) => {
          const on = hover?.id === n.id;
          const dimmed = hover && !on && !linked.has(n.id);
          return (
            <g key={n.id} onMouseEnter={() => interactive && setHover(n)} onMouseLeave={() => setHover(null)}
               style={{ cursor: interactive ? "pointer" : "default" }}>
              <circle cx={px(n.x)} cy={py(n.y)} r={on ? 14 : 9} fill={colorFor(n)} opacity={on ? 0.18 : 0.1} />
              <circle cx={px(n.x)} cy={py(n.y)} r={on ? 7 : 5} fill={colorFor(n)}
                      stroke={on ? "#fff" : "rgba(7,10,20,.8)"} strokeWidth="1.5"
                      opacity={dimmed ? 0.3 : 1} style={{ transition: "opacity .2s" }} />
            </g>
          );
        })}
      </svg>

      {interactive && (
        <div style={{ minHeight: 40, marginTop: 10 }} aria-live="polite">
          {hover ? (
            <span style={{ fontSize: 13.5 }}>
              <span className="mono" style={{ color: colorFor(hover), fontSize: 12 }}>{hover.year ? `${hover.year} · ` : ""}{hover.cluster}</span>
              <br />{hover.label}
            </span>
          ) : gapHover != null ? (
            <span style={{ fontSize: 13.5 }}>
              <span className="mono amber" style={{ fontSize: 12 }}>GAP {String.fromCharCode(65 + gapHover)}</span>
              <br />{gaps[gapHover]?.title || "Sparse region — little published work here."}
            </span>
          ) : (
            <span className="mono faint" style={{ fontSize: 12 }}>hover a paper or an amber void</span>
          )}
        </div>
      )}

      {showLegend && (
        <div className="row wrap" style={{ gap: 14, marginTop: 8 }}>
          {(data.clusters || [])
            .map((c, i) => ({ ...c, color: CLUSTER_COLORS[i % CLUSTER_COLORS.length] }))
            .sort((a, b) => (b.size || 0) - (a.size || 0))
            .slice(0, 6)
            .map((c) => (
              <span key={c.name} className="mono dim" style={{ fontSize: 12, display: "inline-flex", alignItems: "center", gap: 6 }}>
                <span style={{ width: 9, height: 9, borderRadius: 9, background: c.color }} />
                {c.name} · {c.size}
              </span>
            ))}
          {(data.clusters || []).length > 6 && (
            <span className="mono faint" style={{ fontSize: 12 }}>+{data.clusters.length - 6} more topics</span>
          )}
          <span className="mono amber" style={{ fontSize: 12, display: "inline-flex", alignItems: "center", gap: 6 }}>
            <span style={{ width: 9, height: 9, borderRadius: 9, border: "1px dashed #F5B642" }} /> gap
          </span>
        </div>
      )}
    </div>
  );
}
