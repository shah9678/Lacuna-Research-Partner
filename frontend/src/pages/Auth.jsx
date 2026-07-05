import { useState } from "react";
import { useNavigate, useSearchParams, Link } from "react-router-dom";
import { useAuth } from "../store/AuthContext";
import Logo from "../components/Logo";

export default function Auth() {
  const [params] = useSearchParams();
  const [mode, setMode] = useState(params.get("mode") === "signup" ? "signup" : "login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const { login, signup } = useAuth();
  const navigate = useNavigate();

  const submit = async (e) => {
    e.preventDefault();
    setErr(""); setBusy(true);
    try {
      if (mode === "signup") await signup(email, password, name);
      else await login(email, password);
      navigate("/app");
    } catch (e) {
      setErr(e.message || "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };

  const signup_ = mode === "signup";

  return (
    <div style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24 }}>
      <div style={{ width: "100%", maxWidth: 420 }}>
        <div style={{ marginBottom: 28, display: "flex", justifyContent: "center" }}>
          <Logo />
        </div>
        <div className="card" style={{ padding: 30 }}>
          <h2 style={{ fontSize: 26, marginBottom: 6 }}>
            {signup_ ? "Start your first project" : "Welcome back"}
          </h2>
          <p className="dim" style={{ fontSize: 14, marginBottom: 22 }}>
            {signup_ ? "50 credits on the house — enough to map a small corpus." : "Pick up where the question left off."}
          </p>

          <form onSubmit={submit}>
            {signup_ && (
              <div style={{ marginBottom: 14 }}>
                <label>Name</label>
                <input value={name} onChange={(e) => setName(e.target.value)}
                       placeholder="Ada Lovelace" />
              </div>
            )}
            <div style={{ marginBottom: 14 }}>
              <label>Email</label>
              <input type="email" required value={email}
                     onChange={(e) => setEmail(e.target.value)} placeholder="you@lab.edu" />
            </div>
            <div style={{ marginBottom: 18 }}>
              <label>Password</label>
              <input type="password" required value={password}
                     onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" />
            </div>

            {err && (
              <div style={{ color: "var(--danger)", fontSize: 13.5, marginBottom: 14 }}>{err}</div>
            )}

            <button className="btn btn-primary" disabled={busy}
                    style={{ width: "100%", justifyContent: "center" }}>
              {busy ? "One moment…" : signup_ ? "Create account" : "Sign in"}
            </button>
          </form>

          <div style={{ marginTop: 18, fontSize: 13.5 }} className="dim">
            {signup_ ? "Already have an account? " : "New here? "}
            <button
              onClick={() => { setMode(signup_ ? "login" : "signup"); setErr(""); }}
              style={{ background: "none", border: "none", color: "var(--teal)",
                       cursor: "pointer", font: "inherit", padding: 0 }}>
              {signup_ ? "Sign in" : "Create one"}
            </button>
          </div>
        </div>

        <div className="mono" style={{ textAlign: "center", marginTop: 18, fontSize: 12, color: "var(--ink-faint)" }}>
          demo login — demo@lacuna.ai / research
        </div>
        <div style={{ textAlign: "center", marginTop: 10 }}>
          <Link to="/" className="dim mono" style={{ fontSize: 12 }}>← back to home</Link>
        </div>
      </div>
    </div>
  );
}
