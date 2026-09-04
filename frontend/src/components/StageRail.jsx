/**
 * The pipeline, as navigation.
 *
 * Three states, and the third is the one that matters: **done**, **available**,
 * and **locked with a stated reason**. The old workspace rendered locked steps
 * as ordinary empty cards, so a user could stare at "Design the experiment"
 * with no idea that it needed a hypothesis first. Here the rail refuses the
 * click and says why on hover — the reason travels with the lock.
 *
 * It scrolls horizontally rather than wrapping, so the sequence stays readable
 * as a sequence on a narrow screen instead of collapsing into a block of chips.
 */
export default function StageRail({ stages, active, status, lockedReason, onSelect }) {
  return (
    <div className="row" style={{
      gap: 4, overflowX: "auto", paddingBottom: "var(--s4)",
      scrollbarWidth: "none", msOverflowStyle: "none",
    }}>
      {stages.map((s, i) => {
        const done = status[s.key];
        const isActive = active === s.key;
        const reason = lockedReason(s.key);
        const locked = !!reason && !done;

        return (
          <div key={s.key} className="row" style={{ flex: "none" }}>
            {i > 0 && (
              <span aria-hidden="true" style={{
                width: 14, height: 1, flex: "none",
                background: done || status[stages[i - 1].key] ? "var(--teal-edge)" : "var(--line)",
              }} />
            )}
            <button
              onClick={() => !locked && onSelect(s.key)}
              disabled={locked}
              title={reason || undefined}
              aria-current={isActive ? "step" : undefined}
              className="mono"
              style={{
                display: "inline-flex", alignItems: "center", gap: 7,
                padding: "7px 13px", borderRadius: "var(--r-full)",
                fontSize: "var(--t-sm)", whiteSpace: "nowrap",
                cursor: locked ? "not-allowed" : "pointer",
                border: `1px solid ${
                  isActive ? "var(--teal)" : done ? "var(--teal-edge)" : "var(--line)"
                }`,
                background: isActive ? "var(--teal-wash)" : "transparent",
                color: isActive ? "var(--teal)"
                     : done ? "var(--ink)"
                     : locked ? "var(--ink-ghost)" : "var(--ink-dim)",
                opacity: locked ? 0.6 : 1,
                transition: "all var(--fast) var(--ease)",
              }}
            >
              <StateGlyph done={done} active={isActive} locked={locked} n={s.n} />
              {s.label}
              {s.free && <span className="tag tag-teal" style={{ padding: "1px 5px" }}>free</span>}
            </button>
          </div>
        );
      })}
    </div>
  );
}

function StateGlyph({ done, active, locked, n }) {
  if (done) {
    return (
      <span aria-hidden="true" style={{
        width: 15, height: 15, borderRadius: "var(--r-full)", flex: "none",
        display: "grid", placeItems: "center", fontSize: 9, fontWeight: 700,
        background: "var(--teal)", color: "#04241E",
      }}>
        ✓
      </span>
    );
  }
  if (locked) return <span aria-hidden="true" style={{ fontSize: 10, opacity: 0.7 }}>🔒</span>;
  if (active) {
    return <span aria-hidden="true" className="dot pulse-dot" style={{ background: "var(--teal)" }} />;
  }
  return <span aria-hidden="true" style={{ fontSize: "var(--t-xs)", opacity: 0.65 }}>{n}</span>;
}
