import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../store/AuthContext";
import Logo from "./Logo";

export default function Nav() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  return (
    <header style={{
      borderBottom: "1px solid var(--line)",
      background: "rgba(14,18,32,0.72)",
      backdropFilter: "blur(12px)",
      position: "sticky", top: 0, zIndex: 50,
    }}>
      <div className="container" style={{
        display: "flex", alignItems: "center", justifyContent: "space-between",
        height: 66,
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: 28 }}>
          <Logo to={user ? "/app" : "/"} />
          {user && (
            <nav style={{ display: "flex", gap: 20 }} className="mono">
              <Link to="/app" className="dim" style={{ fontSize: 13 }}>Projects</Link>
              <Link to="/billing" className="dim" style={{ fontSize: 13 }}>Billing</Link>
            </nav>
          )}
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          {user ? (
            <>
              <Link to="/billing" className="pill" title="Credit balance">
                <span style={{ width: 7, height: 7, borderRadius: 7, background: "var(--teal)" }} />
                <span style={{ color: "var(--ink)" }}>{user.credits}</span> credits
              </Link>
              <button className="btn btn-ghost" style={{ padding: "8px 14px" }}
                      onClick={() => { logout(); navigate("/"); }}>
                Sign out
              </button>
            </>
          ) : (
            <>
              <Link to="/auth" className="dim mono" style={{ fontSize: 13 }}>Sign in</Link>
              <Link to="/auth?mode=signup" className="btn btn-primary" style={{ padding: "9px 16px" }}>
                Start free
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
