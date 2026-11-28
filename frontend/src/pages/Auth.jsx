import { useState } from "react";
import { useNavigate, useSearchParams, Link } from "react-router-dom";
import { useAuth } from "../store/AuthContext";
import Logo from "../components/Logo";
import Atlas from "../components/viz/Atlas";

// Demo mode (default ON): visitors just enter a name — no email/password.
// Set VITE_DEMO_MODE=false in frontend/.env to bring back the real login form.
const DEMO_MODE = import.meta.env.VITE_DEMO_MODE !== "false";

export default function Auth() {
  return DEMO_MODE ? <DemoAuth /> : <RealAuth />;
}

function DemoAuth() {
  const [name, setName] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const { demoLogin } = useAuth();
  const navigate = useNavigate();

  const submit = async (e) => {
    e.preventDefault();
    setErr(""); setBusy(true);
    try {
      await demoLogin(name.trim());
      navigate("/app");
    } catch (e) {
      setErr(e.message === "Failed to fetch"
        ? "Can't reach the server — is the backend running?"
        : e.message || "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="split-2" style={{ minHeight: "100vh", display: "grid", gridTemplateColumns: "1.1fr 0.9fr" }}>
      {/* art side */}
      <div className="hide-md" style={{ position: "relative", borderRight: "1px solid var(--line)", overflow: "hidden",
           background: "radial-gradient(700px 500px at 40% 40%, rgba(53,224,196,.08), transparent)" }}>
        <div style={{ position: "absolute", inset: 0 }}><Atlas /></div>
        <div style={{ position: "absolute", left: 40, top: 32 }}><Logo /></div>
        <div style={{ position: "absolute", left: 40, right: 40, bottom: 44 }}>
          <p className="serif" style={{ fontSize: 30, lineHeight: 1.25, maxWidth: 480, margin: "0 0 12px" }}>
            “The most exciting phrase in science is not ‘Eureka!’ but ‘That's funny…’”
          </p>
          <span className="mono faint" style={{ fontSize: 12 }}>— often attributed to Isaac Asimov</span>
        </div>
      </div>

      {/* form side */}
      <div style={{ display: "grid", placeItems: "center", padding: "40px 20px" }}>
        <div className="fade-up" style={{ width: "100%", maxWidth: 400 }}>
          <div className="hide-sm" style={{ marginBottom: 36 }} />
          <div style={{ marginBottom: 30 }} className="row">
            <span className="pill"><span className="dot dot-live" /> demo · no account needed</span>
          </div>
          <h1 style={{ fontSize: "clamp(34px, 4vw, 46px)", marginBottom: 12 }}>
            What should we<br /><span className="serif grad-text">call you?</span>
          </h1>
          <p className="dim" style={{ fontSize: 16, marginBottom: 30 }}>
            Just your name — we'll set up a research workspace with free credits so you can explore everything.
          </p>
          <form onSubmit={submit}>
            <label htmlFor="demo-name">Your name</label>
            <input id="demo-name" required autoFocus value={name} autoComplete="name"
                   onChange={(e) => setName(e.target.value)} placeholder="Ada Lovelace"
                   style={{ fontSize: 17, padding: "15px 17px", marginBottom: 16 }} />
            {err && (
              <div role="alert" className="card" style={{ borderColor: "rgba(255,107,107,.4)", color: "var(--danger)", fontSize: 14, padding: "10px 14px", marginBottom: 14 }}>{err}</div>
            )}
            <button className="btn btn-primary btn-lg" disabled={busy || !name.trim()} style={{ width: "100%" }}>
              {busy ? <><span className="spinner" /> Preparing your atlas…</> : <>Enter Lacuna <span className="arrow">→</span></>}
            </button>
          </form>
          <div className="row wrap" style={{ gap: 16, marginTop: 22 }}>
            {["50 free credits", "7 open sources", "nothing to install"].map((t) => (
              <span key={t} className="mono dim" style={{ fontSize: 12 }}><span className="teal">✓</span> {t}</span>
            ))}
          </div>
          <div style={{ marginTop: 34 }}>
            <Link to="/" className="dim mono" style={{ fontSize: 12 }}>← back to home</Link>
          </div>
        </div>
      </div>
    </div>
  );
}

function RealAuth() {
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
