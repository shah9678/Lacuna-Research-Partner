import { useEffect, useState } from "react";
import Nav from "../components/Nav";
import { api } from "../api/client";
import { useAuth } from "../store/AuthContext";

export default function Billing() {
  const { user, setCredits, refresh } = useAuth();
  const [pricing, setPricing] = useState(null);
  const [ledger, setLedger] = useState([]);
  const [busy, setBusy] = useState("");

  const loadLedger = () => api.ledger().then(setLedger);
  useEffect(() => {
    api.pricing().then(setPricing);
    loadLedger();
  }, []);

  const topup = async (credits) => {
    setBusy("t" + credits);
    try {
      const u = await api.topup(credits);
      setCredits(u.credits);
      await loadLedger();
    } finally { setBusy(""); }
  };

  const choosePlan = async (plan) => {
    setBusy("p" + plan);
    try {
      const u = await api.changePlan(plan);
      setCredits(u.credits);
      await refresh();
      await loadLedger();
    } finally { setBusy(""); }
  };

  return (
    <>
      <Nav />
      <main className="container" style={{ padding: "48px 28px 80px" }}>
        <div className="eyebrow" style={{ marginBottom: 12 }}>Billing</div>
        <div style={{ display: "flex", alignItems: "baseline", gap: 16, marginBottom: 4 }}>
          <h1 style={{ fontSize: 34 }}>Credits</h1>
          <span style={{ fontFamily: "var(--font-display)", fontSize: 34, fontWeight: 700, color: "var(--teal)" }}>
            {user?.credits ?? "—"}
          </span>
        </div>
        <p className="dim" style={{ marginBottom: 36 }}>
          Current plan: <b style={{ color: "var(--ink)" }}>{user?.plan}</b>.
          Every action bills against this balance. (Payments are mocked in this build —
          wire Stripe into the top-up endpoint for production.)
        </p>

        <div className="split-2" style={{ display: "grid", gridTemplateColumns: "1fr 380px", gap: 34, alignItems: "start" }}>
          <div>
            {/* Plans */}
            <h3 style={{ fontSize: 20, marginBottom: 16 }}>Subscription</h3>
            <div className="split-3" style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 12, marginBottom: 34 }}>
              {pricing?.plans.map((p) => (
                <div key={p.key} className="card" style={{ padding: 18,
                     borderColor: user?.plan === p.key ? "var(--teal)" : "var(--line)" }}>
                  <h4 style={{ fontFamily: "var(--font-display)", fontSize: 16, marginBottom: 6 }}>{p.name}</h4>
                  <div style={{ fontFamily: "var(--font-display)", fontSize: 26, fontWeight: 700 }}>
                    ${p.price_usd}<span className="dim mono" style={{ fontSize: 12 }}>/mo</span>
                  </div>
                  <div className="mono" style={{ fontSize: 12, color: "var(--teal)", margin: "6px 0 12px" }}>
                    {p.monthly_credits.toLocaleString()} cr
                  </div>
                  <button className="btn btn-ghost" style={{ width: "100%", justifyContent: "center", padding: "8px" }}
                          disabled={busy || user?.plan === p.key}
                          onClick={() => choosePlan(p.key)}>
                    {user?.plan === p.key ? "current" : busy === "p" + p.key ? "…" : "switch"}
                  </button>
                </div>
              ))}
            </div>

            {/* Top-ups */}
            <h3 style={{ fontSize: 20, marginBottom: 16 }}>One-time top-up</h3>
            <div className="split-3" style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 12, marginBottom: 34 }}>
              {pricing?.topups.map((t) => (
                <div key={t.credits} className="card" style={{ padding: 18 }}>
                  <div style={{ fontFamily: "var(--font-display)", fontSize: 24, fontWeight: 700, color: "var(--teal)" }}>
                    +{t.credits}
                  </div>
                  <div className="dim mono" style={{ fontSize: 12, marginBottom: 12 }}>${t.price_usd}</div>
                  <button className="btn btn-amber" style={{ width: "100%", justifyContent: "center", padding: "8px" }}
                          disabled={busy} onClick={() => topup(t.credits)}>
                    {busy === "t" + t.credits ? "…" : "buy"}
                  </button>
                </div>
              ))}
            </div>

            {/* Action costs */}
            <h3 style={{ fontSize: 20, marginBottom: 16 }}>What each action costs</h3>
            <div className="card" style={{ padding: 0, overflow: "hidden" }}>
              {pricing?.actions.map((a, i) => (
                <div key={a.key} style={{
                  display: "flex", justifyContent: "space-between", padding: "12px 18px",
                  borderTop: i ? "1px solid var(--line)" : "none", fontSize: 14,
                }}>
                  <span>{a.label}</span>
                  <span className="mono" style={{ color: "var(--teal)" }}>{a.credits} cr</span>
                </div>
              ))}
            </div>
          </div>

          {/* Ledger */}
          <div className="card" style={{ position: "sticky", top: 90 }}>
            <h3 style={{ fontSize: 18, marginBottom: 14 }}>Activity</h3>
            {ledger.length === 0 ? (
              <p className="dim mono" style={{ fontSize: 13 }}>no activity yet</p>
            ) : (
              <div style={{ display: "grid", gap: 2, maxHeight: 460, overflow: "auto" }}>
                {ledger.map((l, i) => (
                  <div key={i} style={{ display: "flex", justifyContent: "space-between",
                       padding: "9px 0", borderBottom: "1px solid var(--line-soft)", fontSize: 13 }}>
                    <span>
                      <span style={{ display: "block" }}>{l.reason}</span>
                      <span className="mono dim" style={{ fontSize: 11 }}>{l.detail}</span>
                    </span>
                    <span className="mono" style={{
                      color: l.delta >= 0 ? "var(--teal)" : "var(--amber)", whiteSpace: "nowrap",
                    }}>
                      {l.delta >= 0 ? "+" : ""}{l.delta}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </main>
    </>
  );
}
