import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import Nav from "../components/Nav";
import StaticGapMap from "../components/viz/StaticGapMap";
import { ActionButton } from "../components/ui";
import { useAuth } from "../store/AuthContext";
import { useToast } from "../components/Toast";

const MIN_PASSWORD = 10;

/**
 * Sign-in sits beside the live map rather than on an empty page. It costs
 * nothing and it means the last thing someone sees before creating an account
 * is the product working.
 */
export default function Auth() {
  const [params] = useSearchParams();
  const signup = params.get("mode") === "signup";
  const { login, signup: doSignup } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const tooShort = signup && password.length > 0 && password.length < MIN_PASSWORD;

  const submit = async (e) => {
    e.preventDefault();
    setErr("");
    if (tooShort) return;
    setBusy(true);
    try {
      if (signup) {
        await doSignup(email, password, name);
        toast.ok("Welcome to Lacuna", "200 credits added. Power analysis is free forever.");
      } else {
        await login(email, password);
      }
      navigate("/app");
    } catch (e2) {
      setErr(e2.message || "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Nav />
      <main className="container" style={{ paddingBlock: "var(--s12) var(--s16)" }}>
        <div className="grid stack-md" style={{
          gridTemplateColumns: "minmax(0,420px) minmax(0,1fr)",
          gap: "var(--s12)", alignItems: "center",
        }}>
          <div className="fade-up">
            <div className="eyebrow" style={{ marginBottom: 10 }}>
              {signup ? "Create an account" : "Welcome back"}
            </div>
            <h1 className="h-sect" style={{ marginBottom: "var(--s3)" }}>
              {signup ? "Start with 200 credits" : "Sign in"}
            </h1>
            <p className="dim" style={{ fontSize: "var(--t-base)", marginBottom: "var(--s6)" }}>
              {signup
                ? "No card. Enough to map a real 40-paper corpus, and unlimited power analysis."
                : "Pick up where your last map left off."}
            </p>

            <form onSubmit={submit} className="card">
              {signup && (
                <label style={{ display: "block", marginBottom: "var(--s4)" }}>
                  <span className="field-label">Name (optional)</span>
                  <input value={name} onChange={(e) => setName(e.target.value)}
                         placeholder="Ada Lovelace" autoComplete="name" />
                </label>
              )}
              <label style={{ display: "block", marginBottom: "var(--s4)" }}>
                <span className="field-label">Email</span>
                <input type="email" required value={email} autoFocus
                       autoComplete="email"
                       onChange={(e) => setEmail(e.target.value)} placeholder="you@lab.edu" />
              </label>
              <label style={{ display: "block", marginBottom: "var(--s5)" }}>
                <span className="field-label">Password</span>
                <input type="password" required value={password}
                       minLength={signup ? MIN_PASSWORD : undefined}
                       autoComplete={signup ? "new-password" : "current-password"}
                       onChange={(e) => setPassword(e.target.value)} placeholder="••••••••••" />
                {signup && (
                  <span className="mono" style={{
                    fontSize: "var(--t-xs)", marginTop: 6, display: "block",
                    color: tooShort ? "var(--amber)" : "var(--ink-faint)",
                  }}>
                    at least {MIN_PASSWORD} characters
                    {password.length > 0 && ` · ${password.length}`}
                  </span>
                )}
              </label>

              {err && (
                <div className="note note-danger" style={{ marginBottom: "var(--s4)", fontSize: "var(--t-base)" }}>
                  {err}
                </div>
              )}

              <ActionButton className="btn btn-primary btn-block" busy={busy}
                            busyLabel={signup ? "Creating…" : "Signing in…"} disabled={tooShort}>
                {signup ? "Create account" : "Sign in"}
              </ActionButton>
            </form>

            <p className="dim" style={{ marginTop: "var(--s5)", fontSize: "var(--t-base)" }}>
              {signup ? "Already have an account? " : "No account yet? "}
              <Link to={signup ? "/auth" : "/auth?mode=signup"} style={{ color: "var(--teal)" }}>
                {signup ? "Sign in" : "Start free"}
              </Link>
            </p>
          </div>

          <div className="hide-md fade-up" style={{ animationDelay: "100ms" }}>
            <StaticGapMap height={420} />
          </div>
        </div>
      </main>
    </>
  );
}
