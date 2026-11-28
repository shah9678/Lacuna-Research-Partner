import { useEffect, useState } from "react";
import Nav from "../components/Nav";
import { api } from "../api/client";
import { useAuth } from "../store/AuthContext";

export default function Billing() {
  const { user, setCredits, refresh } = useAuth();
  const [pricing, setPricing] = useState(null);
  const [ledger, setLedger] = useState([]);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");

  const loadLedger = () => api.ledger().then(setLedger).catch(() => {});
  useEffect(() => {
    api.pricing().then(setPricing).catch((e) => setErr(e.message));
    loadLedger();
  }, []);

  const act = async (key, fn) => {
    setBusy(key); setErr("");
    try { await fn(); await loadLedger(); }
    catch (e) { setErr(e.message || "Something went wrong."); }
    finally { setBusy(""); }
  };
  const topup = (credits) => act("t" + credits, async () => { const u = await api.topup(credits); setCredits(u.credits); });
  const choosePlan = (plan) => act("p" + plan, async () => { const u = await api.changePlan(plan); setCredits(u.credits); await refresh(); });

  const planName = pricing?.plans.find((p) => p.key === user?.plan)?.name || user?.plan;
  const allowance = pricing?.plans.find((p) => p.key === user?.plan)?.monthly_credits || 50;
  const pct = Math.min(1, (user?.credits || 0) / allowance);

  return (
    <>
      <Nav />
      <main className="container" style={{ padding: "40px 28px 100px" }}>
        {/* balance hero */}
        <section className="card glow-border fade-up between wrap" style={{
          padding: "32px 34px", borderRadius: "var(--r-xl)", marginBottom: 36, gap: 28,
          background: "radial-gradient(500px 220px at 90% 0%, rgba(53,224,196,.14), transparent), linear-gradient(180deg, rgba(23,32,56,.8), rgba(14,20,38,.8))",
        }}>
          <div>
            <span className="eyebrow">Credits</span>
            <div className="row" style={{ alignItems: "baseline", gap: 14, marginTop: 12 }}>
              <span className="grad-text" style={{ fontFamily: "var(--font-display)", fontSize: "clamp(56px, 8vw, 88px)", fontWeight: 700, letterSpacing: "-.05em", lineHeight: 1 }}>
                {user?.credits ?? "—"}
              </span>
              <span className="dim mono" style={{ fontSize: 14 }}>credits available</span>
            </div>
            <div style={{ width: "min(420px, 100%)", height: 6, borderRadius: 6, background: "rgba(255,255,255,.06)", marginTop: 18 }}>
              <div style={{ width: `${pct * 100}%`, height: "100%", borderRadius: 6, background: "var(--grad-brand)" }} />
            </div>
            <div className="mono faint" style={{ fontSize: 12, marginTop: 8 }}>
              Plan: <span style={{ color: "var(--ink)" }}>{planName}</span> · {allowance.toLocaleString()} credits / month
            </div>
          </div>
          <p className="dim" style={{ fontSize: 14, maxWidth: 340, margin: 0 }}>
            Every action bills against this balance and shows its price first.
            <span className="faint"> Payments are simulated in this demo build — nothing is charged.</span>
          </p>
        </section>

        {err && <div role="alert" className="card" style={{ borderColor: "rgba(255,107,107,.4)", color: "var(--danger)", padding: "12px 16px", marginBottom: 20 }}>{err}</div>}

        <div className="split-2" style={{ display: "grid", gridTemplateColumns: "1fr 380px", gap: 32, alignItems: "start" }}>
          <div>
            <h2 style={{ fontSize: 22, marginBottom: 16 }}>Subscription</h2>
            <div className="grid-3" style={{ gap: 14, marginBottom: 38 }}>
              {(pricing?.plans || [0, 1, 2]).map((p, i) => p.key ? (
                <div key={p.key} className={"card card-hover " + (user?.plan === p.key ? "glow-border" : "")} style={{ padding: 22 }}>
                  <div className="between" style={{ marginBottom: 8 }}>
                    <h3 style={{ fontSize: 17 }}>{p.name}</h3>
                    {user?.plan === p.key && <span className="tag">current</span>}
                  </div>
                  <div style={{ fontFamily: "var(--font-display)", fontSize: 34, fontWeight: 700, letterSpacing: "-.03em" }}>
                    ${p.price_usd}<span className="dim mono" style={{ fontSize: 12, fontWeight: 400 }}>/mo</span>
                  </div>
                  <div className="mono teal" style={{ fontSize: 12, margin: "4px 0 16px" }}>{p.monthly_credits.toLocaleString()} cr / month</div>
                  <button className={"btn btn-sm " + (user?.plan === p.key ? "btn-ghost" : "btn-primary")} style={{ width: "100%" }}
                          disabled={!!busy || user?.plan === p.key} onClick={() => choosePlan(p.key)}>
                    {user?.plan === p.key ? "Your plan" : busy === "p" + p.key ? <span className="spinner" /> : `Switch to ${p.name}`}
                  </button>
                </div>
              ) : <div key={i} className="skeleton" style={{ height: 190 }} />)}
            </div>

            <h2 style={{ fontSize: 22, marginBottom: 16 }}>One-time top-up</h2>
            <div className="grid-3" style={{ gap: 14, marginBottom: 38 }}>
              {(pricing?.topups || []).map((t) => (
                <div key={t.credits} className="card card-hover" style={{ padding: 22 }}>
                  <div className="amber" style={{ fontFamily: "var(--font-display)", fontSize: 32, fontWeight: 700, letterSpacing: "-.03em" }}>+{t.credits.toLocaleString()}</div>
                  <div className="dim mono" style={{ fontSize: 12, marginBottom: 16 }}>${t.price_usd} · ${(t.price_usd / t.credits * 100).toFixed(1)}¢ per credit</div>
                  <button className="btn btn-amber btn-sm" style={{ width: "100%" }} disabled={!!busy} onClick={() => topup(t.credits)}>
                    {busy === "t" + t.credits ? <span className="spinner" /> : "Add credits"}
                  </button>
                </div>
              ))}
            </div>

            <h2 style={{ fontSize: 22, marginBottom: 16 }}>What each action costs</h2>
            <div className="card" style={{ padding: 0, overflow: "hidden" }}>
              {(pricing?.actions || []).map((a, i) => (
                <div key={a.key} className="between" style={{ padding: "14px 20px", borderTop: i ? "1px solid var(--line-soft)" : "none", fontSize: 14.5 }}>
                  <span>{a.label}</span>
                  <span className="mono teal">{a.credits} cr</span>
                </div>
              ))}
            </div>
          </div>

          {/* ledger */}
          <div className="card" style={{ position: "sticky", top: 90, padding: 22 }}>
            <div className="between" style={{ marginBottom: 14 }}>
              <h3 style={{ fontSize: 18 }}>Activity</h3>
              <span className="mono faint" style={{ fontSize: 11 }}>{ledger.length} events</span>
            </div>
            {ledger.length === 0 ? (
              <p className="dim mono" style={{ fontSize: 13 }}>No activity yet — run a search to see it here.</p>
            ) : (
              <div style={{ display: "grid", maxHeight: 520, overflow: "auto", position: "relative" }}>
                {ledger.map((l, i) => (
                  <div key={i} className="row" style={{ alignItems: "flex-start", gap: 12, padding: "10px 0", borderBottom: "1px solid var(--line-soft)", fontSize: 13.5 }}>
                    <span style={{ width: 8, height: 8, borderRadius: 8, marginTop: 6, flex: "none", background: l.delta >= 0 ? "var(--teal)" : "var(--amber)" }} />
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <span style={{ display: "block" }}>{l.reason}</span>
                      <span className="mono faint" style={{ fontSize: 11, display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{l.detail}</span>
                    </span>
                    <span className="mono" style={{ color: l.delta >= 0 ? "var(--teal)" : "var(--amber)", whiteSpace: "nowrap" }}>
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
