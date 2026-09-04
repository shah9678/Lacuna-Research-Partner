import { useEffect, useState } from "react";
import Nav from "../components/Nav";
import { ActionButton, Empty, SectionHead, SkeletonRows } from "../components/ui";
import { useToast } from "../components/Toast";
import { api } from "../api/client";
import { useAuth } from "../store/AuthContext";

/**
 * Billing.
 *
 * Metered actions are quoted as "base + tokens" rather than one number, because
 * one number would be a lie: interpreting a 200-paper corpus does not cost what
 * interpreting five does. The activity feed shows the token counts and the
 * dollar cost behind every metered charge, so a user who thinks a charge was
 * wrong can check it instead of taking our word.
 */
export default function Billing() {
  const { user, setCredits, refresh } = useAuth();
  const toast = useToast();
  const [pricing, setPricing] = useState(null);
  const [ledger, setLedger] = useState(null);
  const [org, setOrg] = useState(null);
  const [busy, setBusy] = useState("");
  const [invite, setInvite] = useState("");

  const loadLedger = () => api.ledger().then(setLedger).catch(() => setLedger([]));
  const loadOrg = () => api.org().then(setOrg).catch(() => setOrg(null));

  useEffect(() => {
    api.pricing().then(setPricing).catch(() => {});
    loadLedger();
    loadOrg();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const guard = async (key, fn, okMsg) => {
    setBusy(key);
    try { await fn(); if (okMsg) toast.ok(okMsg); }
    catch (e) { toast.error(e.message); }
    finally { setBusy(""); }
  };

  const topup = (credits, price) => guard(`t${credits}`, async () => {
    const u = await api.topup(credits);
    setCredits(u.credits);
    await loadLedger();
  }, `+${credits.toLocaleString()} credits`);

  const choosePlan = (plan, name) => guard(`p${plan}`, async () => {
    const u = await api.changePlan(plan);
    setCredits(u.credits);
    await Promise.all([refresh(), loadLedger(), loadOrg()]);
  }, `Switched to ${name}`);

  const spent = (ledger || []).filter((l) => l.delta < 0);
  const totalUsd = spent.reduce((s, l) => s + (l.usd_cost || 0), 0);

  return (
    <>
      <Nav />
      <main className="container" style={{ paddingBlock: "var(--s10) var(--s16)" }}>
        <div className="eyebrow" style={{ marginBottom: 10 }}>Billing</div>
        <div className="row gap4 wrap" style={{ alignItems: "baseline", marginBottom: 6 }}>
          <h1 className="h-sect">Credits</h1>
          <span className="display tnum" style={{
            fontSize: 38, fontWeight: 700, color: "var(--teal)", lineHeight: 1,
          }}>
            {user?.credits?.toLocaleString?.() ?? "—"}
          </span>
          {org?.org && <span className="pill">shared pool · {org.org.name}</span>}
        </div>
        <p className="dim" style={{ marginBottom: "var(--s3)" }}>
          Plan: <strong style={{ color: "var(--ink)" }}>{user?.plan}</strong>
        </p>
        <div className="note note-amber" style={{ marginBottom: "var(--s8)", maxWidth: 640 }}>
          Payments are not wired up in this build — top-ups grant credits without charging.
        </div>

        <div className="grid stack-md" style={{
          gridTemplateColumns: "minmax(0,1fr) 400px", gap: "var(--s8)", alignItems: "start",
        }}>
          <div className="stack gap10" style={{ minWidth: 0 }}>
            {/* ------------------------------------------------------ plans */}
            <section>
              <SectionHead title="Subscription" />
              <div className="grid auto-fit-sm">
                {(pricing?.plans ?? []).map((p) => {
                  const current = user?.plan === p.key;
                  return (
                    <div key={p.key} className="card card-hover" style={{
                      borderColor: current ? "var(--teal)" : "var(--line)",
                      padding: "var(--s5)",
                    }}>
                      <h3 style={{ fontSize: "var(--t-md)" }}>{p.name}</h3>
                      <div className="display tnum" style={{ fontSize: 28, fontWeight: 700, marginTop: 6 }}>
                        ${p.price_usd}
                        <span className="mono faint" style={{ fontSize: "var(--t-sm)", fontWeight: 400 }}>/mo</span>
                      </div>
                      <div className="mono tnum" style={{
                        fontSize: "var(--t-sm)", color: "var(--teal)", marginTop: 4,
                      }}>
                        {p.monthly_credits.toLocaleString()} cr
                      </div>
                      <div className="mono faint" style={{
                        fontSize: "var(--t-xs)", marginTop: 4, marginBottom: "var(--s4)", minHeight: 30,
                      }}>
                        {p.seats > 1 ? `${p.seats} seats · ` : ""}
                        {p.rollover ? "rolls over" : "resets monthly"}
                      </div>
                      <ActionButton className={`btn btn-block btn-sm ${current ? "btn-ghost" : "btn-ghost"}`}
                                    busy={busy === `p${p.key}`} disabled={current}
                                    onClick={() => choosePlan(p.key, p.name)}>
                        {current ? "current plan" : "switch"}
                      </ActionButton>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* -------------------------------------------------------- lab */}
            {org?.org && (
              <section>
                <SectionHead
                  title="Lab seats"
                  sub={`${org.seats_used} of ${org.seats_total} seats in use. Everyone here spends from the same pool.`}
                />
                <div className="card card-flush" style={{ marginBottom: "var(--s4)" }}>
                  {(org.members || []).map((m, i) => (
                    <div key={m.id} className="between" style={{
                      padding: "12px 16px", fontSize: "var(--t-base)",
                      borderTop: i ? "1px solid var(--line)" : "none",
                    }}>
                      <span>
                        {m.name || m.email}
                        <span className="tag tag-quiet" style={{ marginLeft: 8 }}>{m.role}</span>
                      </span>
                      {m.role !== "owner" && user?.org_role === "owner" && (
                        <button className="btn-quiet btn-sm"
                                onClick={() => guard(`rm${m.id}`, async () => {
                                  await api.removeMember(m.id); await loadOrg();
                                }, "Seat removed")}>
                          remove
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                {user?.org_role === "owner" && org.seats_used < org.seats_total && (
                  <div className="row gap2">
                    <input value={invite} onChange={(e) => setInvite(e.target.value)}
                           placeholder="colleague@university.edu" type="email" />
                    <ActionButton className="btn btn-ghost" busy={busy === "invite"}
                                  disabled={!invite}
                                  onClick={() => guard("invite", async () => {
                                    await api.addMember(invite); setInvite(""); await loadOrg();
                                  }, "Seat added")}>
                      Add seat
                    </ActionButton>
                  </div>
                )}
              </section>
            )}

            {/* ----------------------------------------------------- topups */}
            <section>
              <SectionHead title="One-time top-up" />
              <div className="grid auto-fit-sm">
                {(pricing?.topups ?? []).map((t) => (
                  <div key={t.credits} className="card card-hover" style={{ padding: "var(--s5)" }}>
                    <div className="display tnum" style={{
                      fontSize: 26, fontWeight: 700, color: "var(--teal)",
                    }}>
                      +{t.credits.toLocaleString()}
                    </div>
                    <div className="mono faint" style={{
                      fontSize: "var(--t-sm)", marginBottom: "var(--s4)",
                    }}>
                      ${t.price_usd}
                    </div>
                    <ActionButton className="btn btn-amber btn-block btn-sm"
                                  busy={busy === `t${t.credits}`}
                                  onClick={() => topup(t.credits, t.price_usd)}>
                      Buy
                    </ActionButton>
                  </div>
                ))}
              </div>
            </section>

            {/* ------------------------------------------------------ rates */}
            <section>
              <SectionHead title="What each action costs" sub={pricing?.metering?.explanation} />
              <div className="card card-flush">
                {(pricing?.actions ?? []).map((a, i) => (
                  <div key={a.key} className="between" style={{
                    gap: "var(--s5)", padding: "13px 18px", alignItems: "flex-start",
                    borderTop: i ? "1px solid var(--line)" : "none",
                  }}>
                    <span style={{ minWidth: 0 }}>
                      <span style={{ fontSize: "var(--t-base)" }}>{a.label}</span>
                      {a.blurb && (
                        <span className="dim" style={{
                          display: "block", fontSize: "var(--t-sm)", marginTop: 2,
                        }}>
                          {a.blurb}
                        </span>
                      )}
                    </span>
                    <span className={`tag ${a.free ? "tag-teal" : "tag-quiet"}`} style={{ flex: "none" }}>
                      {a.free ? "free"
                        : a.metered ? `${a.base_credits} cr + tokens`
                        : a.per_unit_credits ? `${a.base_credits} + ${a.per_unit_credits}/${a.unit}`
                        : `${a.base_credits} cr`}
                    </span>
                  </div>
                ))}
              </div>
              {pricing?.metering?.model && (
                <p className="mono faint" style={{ fontSize: "var(--t-xs)", marginTop: 10 }}>
                  metered against {pricing.metering.model} · 1 credit = ${pricing.credit_value_usd}
                </p>
              )}
            </section>
          </div>

          {/* ---------------------------------------------------- activity */}
          <aside className="card" style={{ position: "sticky", top: 90 }}>
            <h2 style={{ fontSize: "var(--t-md)" }}>Activity</h2>
            <p className="mono faint" style={{ fontSize: "var(--t-xs)", marginTop: 3, marginBottom: "var(--s4)" }}>
              every metered charge shows the tokens behind it
            </p>

            {totalUsd > 0 && (
              <div className="note note-quiet" style={{ marginBottom: "var(--s4)", fontSize: "var(--t-sm)" }}>
                <span className="tnum">${totalUsd.toFixed(4)}</span> of provider cost across{" "}
                <span className="tnum">{spent.length}</span> actions
              </div>
            )}

            {ledger === null ? (
              <SkeletonRows rows={4} height={46} />
            ) : ledger.length === 0 ? (
              <Empty icon="·" locked>No activity yet.</Empty>
            ) : (
              <div className="stack scroll-y" style={{ maxHeight: 540, paddingRight: 4 }}>
                {ledger.map((l, i) => (
                  <div key={i} className="between" style={{
                    gap: "var(--s3)", padding: "10px 0", alignItems: "flex-start",
                    borderBottom: "1px solid var(--line-soft)",
                  }}>
                    <span style={{ minWidth: 0 }}>
                      <span style={{ fontSize: "var(--t-base)" }}>{l.reason.replace(/_/g, " ")}</span>
                      {l.detail && (
                        <span className="mono faint" style={{
                          display: "block", fontSize: "var(--t-xs)", marginTop: 1,
                          overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
                        }}>
                          {l.detail}
                        </span>
                      )}
                      {l.input_tokens > 0 && (
                        <span className="mono tnum" style={{
                          display: "block", fontSize: "var(--t-xs)", color: "var(--ink-ghost)", marginTop: 2,
                        }}>
                          {l.input_tokens.toLocaleString()} in / {l.output_tokens.toLocaleString()} out
                          {l.usd_cost > 0 && ` · $${l.usd_cost.toFixed(4)}`}
                        </span>
                      )}
                    </span>
                    <span className="mono tnum" style={{
                      color: l.delta >= 0 ? "var(--teal)" : "var(--ink-dim)",
                      whiteSpace: "nowrap", fontSize: "var(--t-sm)",
                    }}>
                      {l.delta >= 0 ? "+" : ""}{l.delta}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </aside>
        </div>
      </main>
    </>
  );
}
