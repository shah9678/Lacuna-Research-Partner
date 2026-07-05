import { useState } from "react";

/**
 * Interactive gap map. Takes the backend's gap_analysis payload
 * ({graph:{nodes,edges}, clusters, gaps}) and renders papers as a graph with
 * cluster coloring; hovering a node surfaces its title.
 */
const CLUSTER_COLORS = ["#35E0C4", "#F5B642", "#7CA0FF", "#FF8FB1", "#B8E06A", "#C89BFF"];

export default function GapMap({ data }) {
  const [hover, setHover] = useState(null);
  if (!data?.graph) return null;

  const { nodes, edges } = data.graph;
  const W = 640, H = 420, pad = 34;
  const px = (x) => pad + x * (W - pad * 2);
  const py = (y) => pad + y * (H - pad * 2);

  const clusterColor = {};
  (data.clusters || []).forEach((c, i) => {
    clusterColor[c.name] = CLUSTER_COLORS[i % CLUSTER_COLORS.length];
  });
  const colorFor = (n) => clusterColor[n.cluster] || "#8CA0C8";
  const byId = Object.fromEntries(nodes.map((n) => [n.id, n]));

  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img"
           aria-label="Knowledge gap map" style={{ display: "block" }}>
        {/* plotter frame */}
        <rect x="1" y="1" width={W - 2} height={H - 2} fill="none"
              stroke="rgba(140,165,220,0.12)" rx="10" />

        {edges.map((e, i) => {
          const a = byId[e.source], b = byId[e.target];
          if (!a || !b) return null;
          return (
            <line key={i} x1={px(a.x)} y1={py(a.y)} x2={px(b.x)} y2={py(b.y)}
                  stroke="rgba(53,224,196,0.16)" strokeWidth="1" />
          );
        })}

        {nodes.map((n) => (
          <g key={n.id}
             onMouseEnter={() => setHover(n)}
             onMouseLeave={() => setHover(null)}
             style={{ cursor: "pointer" }}>
            <circle cx={px(n.x)} cy={py(n.y)} r={hover?.id === n.id ? 9 : 6}
                    fill={colorFor(n)}
                    stroke={hover?.id === n.id ? "#fff" : "transparent"}
                    strokeWidth="1.5"
                    style={{ transition: "r 0.12s" }} />
          </g>
        ))}
      </svg>

      <div style={{ minHeight: 22, marginTop: 8 }}>
        {hover ? (
          <span className="mono" style={{ fontSize: 12, color: "var(--ink-dim)" }}>
            {hover.year ? `${hover.year} · ` : ""}{hover.label}
          </span>
        ) : (
          <span className="mono" style={{ fontSize: 12, color: "var(--ink-faint)" }}>
            hover a node to read the paper
          </span>
        )}
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 12, marginTop: 6 }}>
        {(data.clusters || []).map((c, i) => (
          <span key={c.name} className="mono"
                style={{ fontSize: 12, color: "var(--ink-dim)", display: "inline-flex",
                         alignItems: "center", gap: 6 }}>
            <span style={{ width: 9, height: 9, borderRadius: 9,
                           background: CLUSTER_COLORS[i % CLUSTER_COLORS.length] }} />
            {c.name} · {c.size}
          </span>
        ))}
      </div>
    </div>
  );
}
