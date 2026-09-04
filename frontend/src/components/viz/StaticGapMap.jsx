import { useMemo } from "react";

/**
 * A still gap map for the marketing pages.
 *
 * This replaces an animated canvas version that was doing roughly 140,000
 * distance calculations *per frame* — a density grid re-evaluated against every
 * paper sixty times a second — plus a full-surface `ctx.filter` blur, on two
 * different routes. It made the whole page lag.
 *
 * Everything here is computed once in a `useMemo` and emitted as plain SVG.
 * There is no requestAnimationFrame, no canvas, and no filter primitive: the
 * density is suggested with a handful of radial gradients, which the compositor
 * handles for free. Runtime cost after first paint is zero.
 *
 * It still shows the thing that matters — two clusters, a dense field, and one
 * hole carrying a p-value — because that is what the product produces.
 */

const W = 620;
const H = 440;

/** Deterministic PRNG: the marketing image must not change between loads. */
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function buildCorpus() {
  const r = rng(20260903);
  const clusters = [
    { x: 0.26, y: 0.38, n: 21, c: 0, spread: 0.115 },
    { x: 0.33, y: 0.71, n: 13, c: 0, spread: 0.10 },
    { x: 0.79, y: 0.57, n: 17, c: 1, spread: 0.105 },
  ];
  const hole = { x: 0.55, y: 0.45, r: 0.15 };
  const papers = [];

  for (const cl of clusters) {
    let placed = 0, guard = 0;
    while (placed < cl.n && guard++ < 800) {
      const u = Math.max(r(), 1e-6);
      const g = Math.sqrt(-2 * Math.log(u));
      const a = 2 * Math.PI * r();
      const x = cl.x + g * Math.cos(a) * cl.spread;
      const y = cl.y + g * Math.sin(a) * cl.spread;
      if (x < 0.07 || x > 0.93 || y < 0.09 || y > 0.91) continue;
      if (Math.hypot(x - hole.x, y - hole.y) < hole.r) continue;
      papers.push({ x, y, c: cl.c, r: 2.2 + r() * 3.6, hot: r() < 0.14 });
      placed++;
    }
  }

  // Mutual-neighbour links, computed once at module scope rather than per frame.
  const links = [];
  for (let i = 0; i < papers.length; i++) {
    for (let j = i + 1; j < papers.length; j++) {
      if (papers[i].c !== papers[j].c) continue;
      const d = Math.hypot(
        (papers[i].x - papers[j].x) * W,
        (papers[i].y - papers[j].y) * H
      );
      if (d < 72) links.push({ i, j, o: (1 - d / 72) * 0.26 });
    }
  }
  return { papers, hole, links, clusters };
}

export default function StaticGapMap({ height = 440, showCaption = true }) {
  const { papers, hole, links, clusters } = useMemo(buildCorpus, []);
  const X = (u) => 20 + u * (W - 40);
  const Y = (v) => 16 + v * (H - 32);

  return (
    <div style={{
      position: "relative", height,
      borderRadius: "var(--r-lg)", border: "1px solid var(--line)", overflow: "hidden",
      background: "linear-gradient(155deg, rgba(29,39,69,0.5), rgba(8,11,21,0.85))",
      boxShadow: "var(--shadow-lg)",
    }}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" height="100%" role="img"
           preserveAspectRatio="xMidYMid slice"
           aria-label="A computed gap map: two clusters of papers with one statistically significant empty region between them"
           style={{ display: "block" }}>
        <defs>
          {/* Density as gradients rather than a blurred grid — same read, and
              the compositor draws it without touching the CPU. */}
          <radialGradient id="d0">
            <stop offset="0%" stopColor="#35E0C4" stopOpacity="0.34" />
            <stop offset="100%" stopColor="#35E0C4" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="d1">
            <stop offset="0%" stopColor="#8B9DFF" stopOpacity="0.26" />
            <stop offset="100%" stopColor="#8B9DFF" stopOpacity="0" />
          </radialGradient>
        </defs>

        {clusters.map((cl, i) => (
          <ellipse key={i} cx={X(cl.x)} cy={Y(cl.y)}
                   rx={cl.spread * W * 2.1} ry={cl.spread * H * 2.4}
                   fill={`url(#d${cl.c})`} />
        ))}

        {links.map((l, i) => (
          <line key={i}
                x1={X(papers[l.i].x)} y1={Y(papers[l.i].y)}
                x2={X(papers[l.j].x)} y2={Y(papers[l.j].y)}
                stroke="#35E0C4" strokeOpacity={l.o} strokeWidth="0.8" />
        ))}

        {/* The void. Dashed, amber, labelled with the number that matters. */}
        <circle cx={X(hole.x)} cy={Y(hole.y)} r={hole.r * W * 0.98}
                fill="#F5B642" fillOpacity="0.07"
                stroke="#F5B642" strokeOpacity="0.6"
                strokeWidth="1.4" strokeDasharray="6 5" />
        <rect x={X(hole.x) - 33} y={Y(hole.y) - 11} width="66" height="22" rx="6"
              fill="#080B15" fillOpacity="0.92" stroke="#F5B642" strokeOpacity="0.5" />
        <text x={X(hole.x)} y={Y(hole.y) + 4} textAnchor="middle"
              style={{ fontFamily: "var(--font-mono)", fontSize: 12, fill: "#F5B642", fontWeight: 600 }}>
          p = 0.01
        </text>

        {papers.map((p, i) => (
          <circle key={i} cx={X(p.x)} cy={Y(p.y)} r={p.r}
                  fill={p.c === 0 ? "#35E0C4" : "#8B9DFF"}
                  fillOpacity={p.hot ? 0.95 : 0.72} />
        ))}
      </svg>

      {showCaption && (
        <div className="row gap2" style={{
          position: "absolute", left: 14, bottom: 12, right: 14,
          justifyContent: "space-between", flexWrap: "wrap", rowGap: 6,
        }}>
          <span className="pill" style={{
            background: "rgba(8,11,21,0.75)", borderColor: "var(--amber-edge)",
          }}>
            <span className="dot" style={{ background: "var(--amber)" }} />
            <span style={{ color: "var(--amber)", fontSize: "var(--t-sm)" }}>
              1 region emptier than chance
            </span>
          </span>
          <span className="mono" style={{ fontSize: "var(--t-xs)", color: "var(--ink-ghost)" }}>
            51 papers · 2 clusters
          </span>
        </div>
      )}
    </div>
  );
}
