import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";

/**
 * Toasts.
 *
 * The workspace spends credits on almost every action, and the previous build
 * reported that only by silently mutating a number in the nav. A charge is a
 * financial event; it deserves an acknowledgement the user can actually see —
 * and when something fails, the fact that *nothing was charged* is the single
 * most reassuring thing we can say, so it gets said here rather than buried.
 */
const ToastCtx = createContext(null);

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const seq = useRef(0);

  const dismiss = useCallback((id) => {
    setToasts((list) => list.filter((t) => t.id !== id));
  }, []);

  const push = useCallback((toast) => {
    const id = ++seq.current;
    const ttl = toast.ttl ?? (toast.kind === "error" ? 8000 : 4200);
    setToasts((list) => [...list, { ...toast, id }].slice(-4));
    if (ttl > 0) setTimeout(() => dismiss(id), ttl);
    return id;
  }, [dismiss]);

  const api = useMemo(() => ({
    push,
    dismiss,
    ok:    (title, detail) => push({ kind: "ok", title, detail }),
    warn:  (title, detail) => push({ kind: "warn", title, detail }),
    error: (title, detail) => push({ kind: "error", title, detail }),
    /** Charge receipt — shown after any action that moved the balance. */
    charged: (credits, action) =>
      push({
        kind: credits > 0 ? "ok" : "info",
        title: credits > 0 ? `−${credits} credits` : "Free",
        detail: action,
        ttl: 3000,
      }),
  }), [push, dismiss]);

  return (
    <ToastCtx.Provider value={api}>
      {children}
      <div className="toast-layer" role="status" aria-live="polite">
        {toasts.map((t) => (
          <Toast key={t.id} toast={t} onDismiss={() => dismiss(t.id)} />
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

const ICONS = {
  ok: "✓",
  warn: "!",
  error: "×",
  info: "·",
};

const TONE = {
  ok: "var(--teal)",
  warn: "var(--amber)",
  error: "var(--danger)",
  info: "var(--ink-dim)",
};

function Toast({ toast, onDismiss }) {
  const tone = TONE[toast.kind] ?? TONE.info;
  return (
    <div className={`toast toast-${toast.kind}`}>
      <span aria-hidden="true" style={{
        width: 20, height: 20, borderRadius: "var(--r-full)", flex: "none",
        display: "grid", placeItems: "center", marginTop: 1,
        background: `color-mix(in srgb, ${tone} 16%, transparent)`,
        color: tone, fontSize: 12, fontWeight: 700,
      }}>
        {ICONS[toast.kind] ?? ICONS.info}
      </span>
      <div className="grow">
        <div style={{ fontWeight: 550, lineHeight: 1.4 }}>{toast.title}</div>
        {toast.detail && (
          <div className="dim" style={{ fontSize: "var(--t-sm)", marginTop: 2, lineHeight: 1.5 }}>
            {toast.detail}
          </div>
        )}
      </div>
      <button className="btn-quiet" onClick={onDismiss} aria-label="Dismiss"
              style={{ padding: 2, lineHeight: 1, fontSize: 16, borderRadius: 4 }}>
        ×
      </button>
    </div>
  );
}

export const useToast = () => useContext(ToastCtx);
