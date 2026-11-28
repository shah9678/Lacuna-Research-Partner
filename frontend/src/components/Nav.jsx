import { useEffect, useState } from "react";
import { Link, NavLink, useNavigate, useLocation } from "react-router-dom";
import { useAuth } from "../store/AuthContext";
import Logo from "./Logo";

const PUBLIC_LINKS = [
  ["#loop", "How it works"],
  ["#sources", "Sources"],
  ["#output", "Output Mode"],
  ["#pricing", "Pricing"],
  ["#faq", "FAQ"],
];

export default function Nav() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const onLanding = pathname === "/";

  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 12);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  useEffect(() => setOpen(false), [pathname]);

  const appLink = ({ isActive }) => ({
    fontSize: 14, padding: "7px 14px", borderRadius: 999,
    color: isActive ? "var(--ink)" : "var(--ink-dim)",
    background: isActive ? "rgba(255,255,255,.06)" : "transparent",
    transition: "color .2s, background .2s",
  });

  return (
    <header style={{
      position: "sticky", top: 0, zIndex: 50,
      borderBottom: `1px solid ${scrolled ? "var(--line)" : "transparent"}`,
      background: scrolled ? "rgba(7,10,20,0.72)" : "transparent",
      backdropFilter: scrolled ? "blur(18px) saturate(150%)" : "none",
      WebkitBackdropFilter: scrolled ? "blur(18px) saturate(150%)" : "none",
      transition: "background .3s, border-color .3s",
    }}>
      <div className="container between" style={{ height: scrolled ? 62 : 74, transition: "height .3s var(--ease)" }}>
        <div className="row" style={{ gap: 26 }}>
          <Logo to={user ? "/app" : "/"} />
          {user ? (
            <nav className="row hide-sm" style={{ gap: 4 }}>
              <NavLink to="/app" end style={appLink}>Projects</NavLink>
              <NavLink to="/billing" style={appLink}>Credits</NavLink>
              <NavLink to="/" end style={appLink}>Home</NavLink>
            </nav>
          ) : onLanding && (
            <nav className="row hide-md" style={{ gap: 2 }}>
              {PUBLIC_LINKS.map(([h, l]) => (
                <a key={h} href={h} className="dim" style={{ fontSize: 14, padding: "7px 12px" }}>{l}</a>
              ))}
            </nav>
          )}
        </div>

        <div className="row" style={{ gap: 10 }}>
          {user ? (
            <>
              <Link to="/billing" className="pill" title="Credit balance" style={{ color: "var(--ink)" }}>
                <span className="dot dot-live" />
                <b style={{ fontWeight: 500 }}>{user.credits}</b>
                <span className="dim hide-sm">credits</span>
              </Link>
              <div className="row hide-sm" style={{ gap: 8 }}>
                <Avatar name={user.name || user.email} />
              </div>
              <button className="btn btn-ghost btn-sm" onClick={() => { logout(); navigate("/"); }}>
                Sign out
              </button>
            </>
          ) : (
            <>
              <Link to="/auth" className="dim hide-sm" style={{ fontSize: 14, padding: "8px 10px" }}>Sign in</Link>
              <Link to="/auth?mode=signup" className="btn btn-primary btn-sm" style={{ padding: "9px 18px" }}>
                Try Lacuna <span className="arrow">→</span>
              </Link>
              {onLanding && (
                <button className="btn btn-ghost btn-sm show-md" aria-label="Menu" aria-expanded={open}
                        onClick={() => setOpen((o) => !o)} style={{ padding: "8px 11px" }}>
                  <span className="mono" style={{ fontSize: 14 }}>{open ? "✕" : "☰"}</span>
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {open && !user && (
        <nav className="container fade-up" style={{ paddingBottom: 18, display: "grid", gap: 4 }}>
          {PUBLIC_LINKS.map(([h, l]) => (
            <a key={h} href={h} onClick={() => setOpen(false)}
               style={{ padding: "12px 4px", borderBottom: "1px solid var(--line-soft)", fontSize: 16 }}>{l}</a>
          ))}
          <Link to="/auth" style={{ padding: "12px 4px", fontSize: 16 }} className="teal">Sign in</Link>
        </nav>
      )}
    </header>
  );
}

export function Avatar({ name = "", size = 32 }) {
  const initials = name.split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((s) => s[0]?.toUpperCase()).join("") || "·";
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return (
    <span title={name} style={{
      width: size, height: size, borderRadius: size, display: "inline-grid", placeItems: "center",
      fontFamily: "var(--font-display)", fontSize: size * 0.4, fontWeight: 600, color: "#06101C",
      background: `linear-gradient(135deg, hsl(${h} 80% 72%), hsl(${(h + 60) % 360} 80% 62%))`,
    }}>{initials}</span>
  );
}
