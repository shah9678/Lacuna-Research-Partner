/**
 * Shared primitives.
 *
 * These exist because the previous build styled everything inline, which meant
 * a "card" was thirty different objects and nothing could be changed globally.
 * Anything used in more than one place lives here.
 */

/**
 * Empty states carry real weight in this product: most of the workspace is
 * empty until a corpus exists, and an empty panel that just says "no data" is a
 * dead end. Each one says what it will show, what unlocks it, and offers the
 * action that gets you there.
 */
export function Empty({ icon, title, children, action, locked }) {
  return (
    <div className="stack gap3" style={{
      alignItems: "center", textAlign: "center",
      padding: "var(--s10) var(--s5)",
    }}>
      {icon && (
        <div aria-hidden="true" style={{
          width: 44, height: 44, borderRadius: "var(--r)",
          display: "grid", placeItems: "center", fontSize: 19,
          background: locked ? "var(--bg-2)" : "var(--teal-wash)",
          border: `1px solid ${locked ? "var(--line)" : "var(--teal-edge)"}`,
          color: locked ? "var(--ink-ghost)" : "var(--teal)",
        }}>
          {icon}
        </div>
      )}
      {title && <div className="display" style={{ fontSize: "var(--t-lg)", fontWeight: 600 }}>{title}</div>}
      <p className="dim" style={{ fontSize: "var(--t-base)", maxWidth: 400, lineHeight: 1.65 }}>
        {children}
      </p>
      {action}
    </div>
  );
}

/** A labelled number. Used wherever a computed quantity needs to be scannable. */
export function Stat({ label, value, note, tone }) {
  return (
    <div style={{
      padding: "10px 13px", background: "var(--bg-inset)",
      border: "1px solid var(--line)", borderRadius: "var(--r-sm)",
      minWidth: 0,
    }}>
      <div className="mono faint" style={{ fontSize: "var(--t-xs)", letterSpacing: "0.04em" }}>
        {label}
      </div>
      <div className="display tnum" style={{
        fontSize: 21, fontWeight: 650, marginTop: 3, lineHeight: 1.1,
        color: tone || "var(--ink)",
        overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
      }}>
        {value}
      </div>
      {note && (
        <div className="mono faint" style={{ fontSize: "var(--t-xs)", marginTop: 2 }}>{note}</div>
      )}
    </div>
  );
}

/** Section heading with an optional trailing action. */
export function SectionHead({ eyebrow, title, sub, action }) {
  return (
    <div className="between wrap" style={{ marginBottom: "var(--s5)", alignItems: "flex-end" }}>
      <div style={{ minWidth: 0 }}>
        {eyebrow && <div className="eyebrow" style={{ marginBottom: 8 }}>{eyebrow}</div>}
        <h2 className="h-sect">{title}</h2>
        {sub && (
          <p className="dim" style={{ marginTop: 10, maxWidth: 620, fontSize: "var(--t-md)" }}>
            {sub}
          </p>
        )}
      </div>
      {action}
    </div>
  );
}

/** Button that shows in-flight state without changing width and jumping the layout. */
export function ActionButton({ busy, children, busyLabel, className = "btn btn-primary", ...rest }) {
  return (
    <button className={className} disabled={busy || rest.disabled} {...rest}>
      {busy && <span className="spinner" />}
      {busy ? (busyLabel ?? children) : children}
    </button>
  );
}

/** Distinguishes deterministic computation from model output, everywhere. */
export function KindBadge({ kind }) {
  if (kind === "computed") {
    return (
      <span className="tag tag-teal" title="Deterministic — no model involved, same input gives the same answer">
        computed
      </span>
    );
  }
  return (
    <span className="tag tag-quiet" title="Written by a language model from computed results">
      interpreted
    </span>
  );
}

export function CostChip({ spec, free }) {
  if (free || spec?.free) return <span className="tag tag-teal">free</span>;
  if (!spec) return null;
  const text = spec.metered
    ? `${spec.base_credits} cr + tokens`
    : spec.per_unit_credits
      ? `${spec.base_credits} + ${spec.per_unit_credits}/${spec.unit}`
      : `${spec.base_credits} cr`;
  return <span className="tag tag-quiet">{text}</span>;
}

/** Placeholder rows while a list loads — keeps the layout from jumping. */
export function SkeletonRows({ rows = 3, height = 54 }) {
  return (
    <div className="grid" style={{ gap: "var(--s2)" }}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="skel" style={{ height, opacity: 1 - i * 0.18 }} />
      ))}
    </div>
  );
}
