import { useState } from "react";

/**
 * The gap map.
 *
 * Everything drawn here was computed on the server and can be checked:
 * positions come from classical MDS on cosine distance, the shading is a
 * Gaussian KDE, and each outlined void carries a Monte Carlo p-value against a
 * spatially-random null.
 *
 * Two rules this component exists to enforce, because the previous version of
 * the product broke both:
 *
 *   1. It never renders a void the server did not mark significant. The old map
 *      drew three "gaps" for every corpus, always.
 *   2. It always shows how much the projection can be trusted. A pretty map of
 *      an untrustworthy embedding is the most misleading thing we could ship,
 *      so trustworthiness sits on the face of the chart, not in a tooltip.
 */
const CLUSTER_COLORS = ["#35E0C4", "#F5B642", "#7CA0FF", "#FF8FB1", "#B8E06A", "#C89BFF"];

const W = 680;
const H = 460;
const PAD = 30;

const px = (x) => PAD + x * (W - PAD * 2);
const py = (y) => PAD + y * (H - PAD * 2);

export default function GapMap({ data, onSelectVoid, selectedVoidId }) {
  const [hover, setHover] = useState(null);

  if (!data) return null;

  // The server refuses to map a corpus it cannot map. Show why, not an empty box.
  if (data.status === "corpus_too_small" || data.status === "map_only" ||
      data.status === "projection_unreliable" || data.status === "degenerate_layout") {
    return <MapNotice data={data} />;
  }

  const nodes = data.graph?.nodes || [];
  const edges = data.graph?.edges || [];
  const voids = data.voids || [];
  const channels = data.channels || [];
  const field = data.density_field || [];
  const byId = Object.fromEntries(nodes.map((n) => [n.id, n]));
  const colorFor = (n) => CLUSTER_COLORS[(n.cluster ?? 0) % CLUSTER_COLORS.length];

  const maxCites = Math.max(1, ...nodes.map((n) => n.citations || 0));
  const radius = (n) => 3.5 + 4.5 * Math.sqrt((n.citations || 0) / maxCites);

  const trust = data.method?.trustworthiness ?? 0;

  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img"
           aria-label="Computed knowledge gap map" style={{ display: "block" }}>
        <defs>
          <clipPath id="plot">
            <rect x={PAD} y={PAD} width={W - PAD * 2} height={H - PAD * 2} rx="8" />
          </clipPath>
          {/* The KDE is evaluated on a coarse grid for payload size, so drawing
              the cells raw renders a continuous field as hard tiles. Blurring
              back to roughly the cell pitch restores what the estimate actually
              is — a smooth surface — without shipping a finer grid. */}
          <filter id="soften" x="-12%" y="-12%" width="124%" height="124%">
            <feGaussianBlur stdDeviation="6" />
          </filter>
          <filter id="soften-void" x="-10%" y="-10%" width="120%" height="120%">
            <feGaussianBlur stdDeviation="3.5" />
          </filter>
        </defs>

        <rect x="1" y="1" width={W - 2} height={H - 2} fill="var(--bg-inset)"
              stroke="var(--line)" rx="10" />

        <g clipPath="url(#plot)">
          <DensityField field={field} />

          {edges.map((e, i) => {
            const a = byId[e.source];
            const b = byId[e.target];
            if (!a || !b) return null;
            return (
              <line key={i} x1={px(a.x)} y1={py(a.y)} x2={px(b.x)} y2={py(b.y)}
                    stroke="rgba(53,224,196,0.18)"
                    strokeWidth={0.5 + (e.similarity || 0) * 1.5} />
            );
          })}

          {channels.map((c) => (
            <VoidRegion key={c.id} region={c} kind="channel"
                        selected={selectedVoidId === c.id}
                        onSelect={() => onSelectVoid?.(c)} />
          ))}
          {voids.map((v) => (
            <VoidRegion key={v.id} region={v} kind="void"
                        selected={selectedVoidId === v.id}
                        onSelect={() => onSelectVoid?.(v)} />
          ))}

          {nodes.map((n) => (
            <circle key={n.id} cx={px(n.x)} cy={py(n.y)}
                    r={hover?.id === n.id ? radius(n) + 3 : radius(n)}
                    fill={colorFor(n)}
                    fillOpacity={hover && hover.id !== n.id ? 0.35 : 0.9}
                    stroke={hover?.id === n.id ? "#fff" : "transparent"}
                    strokeWidth="1.5"
                    style={{ cursor: "pointer", transition: "r .12s, fill-opacity .12s" }}
                    onMouseEnter={() => setHover(n)}
                    onMouseLeave={() => setHover(null)} />
          ))}
        </g>

        {/* Projection quality, on the face of the chart. */}
        <text x={W - PAD} y={H - 10} textAnchor="end"
              style={{ fontFamily: "var(--font-mono)", fontSize: 10,
                       fill: trust >= 0.8 ? "var(--ink-faint)" : "var(--amber)" }}>
          projection fidelity {(trust * 100).toFixed(0)}%
          {trust < 0.8 ? " — read positions loosely" : ""}
        </text>
      </svg>

      <div style={{ minHeight: 34, marginTop: 8 }}>
        {hover ? (
          <div>
            <span style={{ fontSize: 13 }}>{hover.label}</span>
            <span className="mono dim" style={{ display: "block", fontSize: 11, marginTop: 2 }}>
              {hover.year || "n.d."} · {hover.citations || 0} citations
              {hover.has_full_text ? " · full text" : " · abstract only"}
            </span>
          </div>
        ) : (
          <span className="mono" style={{ fontSize: 11, color: "var(--ink-faint)" }}>
            circle size = citation count · shading = publication density · hover a paper
          </span>
        )}
      </div>

      <Legend clusters={data.clusters || []} />
      <EmbeddingNote method={data.method || {}} />
      <MethodNote data={data} />
    </div>
  );
}

/** KDE density, as translucent cells. Denser literature reads brighter. */
function DensityField({ field }) {
  if (!field.length) return null;
  const rows = field.length;
  const cell = (W - PAD * 2) / rows;
  const out = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < field[r].length; c++) {
      const v = field[r][c];
      if (v < 0.05) continue;
      out.push(
        <rect key={`${r}-${c}`}
              x={PAD + c * cell} y={PAD + r * cell}
              width={cell + 0.5} height={cell + 0.5}
              fill="#35E0C4" opacity={Math.min(0.5, v * 0.5)} />
      );
    }
  }
  return <g filter="url(#soften)">{out}</g>;
}

/**
 * A significant void. `grid` is the exact set of cells the server found sparse,
 * so the shape drawn is the shape measured rather than a circle approximating it.
 */
function VoidRegion({ region, kind, selected, onSelect }) {
  const isChannel = kind === "channel";
  const stroke = isChannel ? "#7CA0FF" : "#F5B642";
  const cells = region.grid || [];
  const cx = px(region.centroid.x);
  const cy = py(region.centroid.y);

  // Cells tile at exactly grid size. Drawing them oversized to cover a
  // subsampled grid overlapped every neighbour and left visible seams.
  const cw = (cells[0]?.w ?? 0) * (W - PAD * 2);
  const ch = (cells[0]?.w ?? 0) * (H - PAD * 2);
  const label = `p=${region.p_value}`;

  return (
    <g style={{ cursor: "pointer" }} onClick={onSelect}>
      <g filter="url(#soften-void)">
        {cells.map((cell, i) => (
          <rect key={i} x={px(cell.x)} y={py(cell.y)} width={cw + 1} height={ch + 1}
                fill={stroke} opacity={selected ? 0.34 : 0.22} />
        ))}
      </g>
      <circle cx={cx} cy={cy} r={selected ? 13 : 10}
              fill="none" stroke={stroke} strokeWidth={selected ? 2 : 1.2}
              strokeDasharray={isChannel ? "4 3" : "none"} />
      {/* The label sits on top of the region's own fill, so it needs its own
          ground to stay readable rather than relying on contrast that varies
          with how many cells happen to be underneath it. */}
      <rect x={cx - label.length * 3.5} y={cy + 15} rx="3"
            width={label.length * 7} height={16}
            fill="var(--bg-inset)" opacity="0.92" stroke={stroke} strokeOpacity="0.4" />
      <text x={cx} y={cy + 26} textAnchor="middle"
            style={{ fontFamily: "var(--font-mono)", fontSize: 11.5, fill: stroke }}>
        {label}
      </text>
    </g>
  );
}

function Legend({ clusters }) {
  if (!clusters.length) return null;
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 12, marginTop: 10 }}>
      {clusters.map((c, i) => (
        <span key={c.id ?? i} className="mono"
              style={{ fontSize: 11, color: "var(--ink-dim)", display: "inline-flex",
                       alignItems: "center", gap: 6 }}>
          <span style={{ width: 9, height: 9, borderRadius: 9,
                         background: CLUSTER_COLORS[i % CLUSTER_COLORS.length] }} />
          {c.name} · {c.size}
        </span>
      ))}
    </div>
  );
}

/**
 * Which embedding produced these distances.
 *
 * It changes how the map should be read, so it is stated on the page rather
 * than buried in the method details. Lexical distances open voids that are
 * really vocabulary differences; semantic ones largely do not. And a silent
 * downgrade from semantic to lexical would be the same class of dishonesty
 * this rewrite exists to remove, so a failed dense call says so here.
 */
function EmbeddingNote({ method }) {
  if (method.degraded) {
    return (
      <div style={{
        marginTop: 10, padding: "10px 13px", fontSize: 12.5, lineHeight: 1.6,
        borderRadius: "var(--r-sm)", background: "rgba(245,182,66,0.07)",
        border: "1px solid rgba(245,182,66,0.35)", color: "var(--amber)",
      }}>
        {method.degraded_reason}
      </div>
    );
  }
  if (method.embedding_is_semantic) {
    return (
      <div className="mono" style={{ marginTop: 10, fontSize: 11, color: "var(--teal)" }}>
        semantic embeddings — papers that say the same thing in different words sit together
      </div>
    );
  }
  return (
    <div className="mono" style={{ marginTop: 10, fontSize: 11, color: "var(--ink-faint)",
                                   lineHeight: 1.6 }}>
      lexical embeddings — two papers describing one idea in different vocabulary sit
      apart, so some emptiness here may be wording rather than absence
    </div>
  );
}

/**
 * How the map was made and what it could not have seen. Always rendered — the
 * detection limit is the difference between "there is no gap here" and "any gap
 * here is too small for this corpus to resolve".
 */
function MethodNote({ data }) {
  const m = data.method || {};
  const n = data.null_model || {};
  return (
    <details style={{ marginTop: 12 }}>
      <summary className="mono" style={{ fontSize: 11, color: "var(--ink-faint)", cursor: "pointer" }}>
        how this was computed
      </summary>
      <div className="mono" style={{ fontSize: 11, color: "var(--ink-dim)", marginTop: 8,
                                     lineHeight: 1.7, paddingLeft: 12,
                                     borderLeft: "1px solid var(--line)" }}>
        <div>embedding · {m.embedding}{m.embedding_is_semantic ? " (semantic)" : " (lexical)"}</div>
        <div>projection · {m.projection}</div>
        <div>density · {m.density}</div>
        <div>
          significance · {n.test} ({n.simulations} simulations, α={n.alpha})
        </div>
        <div>
          tested {n.candidates_tested} candidate regions, {n.candidates_significant} significant
        </div>
        {n.detection_limit_note && (
          <div style={{ color: "var(--amber)", marginTop: 6 }}>{n.detection_limit_note}</div>
        )}
      </div>
    </details>
  );
}

/** The corpus could not support a map. Say what is missing and what to do. */
function MapNotice({ data }) {
  return (
    <div style={{ padding: "22px 18px", background: "var(--bg-inset)",
                  border: "1px solid var(--line)", borderRadius: "var(--r)" }}>
      <div className="mono" style={{ fontSize: 11, color: "var(--amber)", marginBottom: 8 }}>
        {data.status.replace(/_/g, " ")}
      </div>
      <p style={{ fontSize: 14, margin: 0, color: "var(--ink-dim)", lineHeight: 1.6 }}>
        {data.message}
      </p>
      {data.method && (
        <div className="mono" style={{ fontSize: 11, color: "var(--ink-faint)", marginTop: 10 }}>
          {data.n_papers} papers · projection fidelity{" "}
          {((data.method.trustworthiness || 0) * 100).toFixed(0)}%
        </div>
      )}
    </div>
  );
}
