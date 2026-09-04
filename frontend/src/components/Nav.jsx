import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../store/AuthContext";
import Logo from "./Logo";

/**
 * The credit balance is the one number a user needs at all times — every action
 * spends it — so it lives in the nav and turns amber when it is running low
 * enough to interrupt work mid-project.
 */
const LOW_BALANCE = 100;

export default function Nav() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();

  const low = user && user.credits < LOW_BALANCE;
  const link = (to, label) => (
    <Link to={to} className="mono" style={{
      fontSize: "var(--t-sm)",
      color: pathname.startsWith(to) ? "var(--ink)" : "var(--ink-dim)",
      padding: "4px 2px",
      borderBottom: `1.5px solid ${pathname.startsWith(to) ? "var(--teal)" : "transparent"}`,
      transition: "color var(--fast)",
    }}>
      {label}
    </Link>
  );

  return (
    <header className="glass" style={{
      borderBottom: "1px solid var(--line)",
      position: "sticky", top: 0, zIndex: 50, height: "var(--nav-h)",
    }}>
      <div className="container-wide between" style={{ height: "100%" }}>
        <div className="row gap6">
          <Logo to={user ? "/app" : "/"} />
          {user && (
            <nav className="row gap5 hide-sm">
              {link("/app", "Projects")}
              {link("/billing", "Billing")}
            </nav>
          )}
        </div>

        <div className="row gap3">
          {user ? (
            <>
              <Link to="/billing" className="pill tnum"
                    title={low ? "Running low — top up to avoid interrupting a project"
                               : "Credit balance"}
                    style={{
                      borderColor: low ? "var(--amber-edge)" : "var(--line)",
                      color: low ? "var(--amber)" : "var(--ink-dim)",
                    }}>
                <span className={"dot" + (low ? " pulse-dot" : "")}
                      style={{ background: low ? "var(--amber)" : "var(--teal)" }} />
                <span style={{ color: low ? "var(--amber)" : "var(--ink)" }}>
                  {user.credits?.toLocaleString?.() ?? user.credits}
                </span>
                <span className="hide-sm">credits</span>
              </Link>
              <button className="btn btn-ghost btn-sm"
                      onClick={() => { logout(); navigate("/"); }}>
                Sign out
              </button>
            </>
          ) : (
            <>
              <Link to="/auth" className="mono dim hide-sm" style={{ fontSize: "var(--t-sm)" }}>
                Sign in
              </Link>
              <Link to="/auth?mode=signup" className="btn btn-primary btn-sm">Start free</Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
