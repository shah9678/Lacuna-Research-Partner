import { Link } from "react-router-dom";

/** Wordmark: "lacuna" — a gap. The dot on the i is the gap itself, in amber.
 *  Note: SVG presentation attributes don't resolve CSS var(), so colors are
 *  the literal token hex values. */
const TEAL = "#35E0C4";
const AMBER = "#F5B642";

export default function Logo({ to = "/" }) {
  return (
    <Link to={to} style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
      <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true">
        <circle cx="13" cy="13" r="11" fill="none" stroke={TEAL} strokeWidth="1.4" opacity="0.5" />
        <circle cx="8" cy="10" r="2" fill={TEAL} />
        <circle cx="18" cy="9" r="2" fill={TEAL} />
        <circle cx="16" cy="18" r="2" fill={TEAL} />
        <circle cx="13" cy="13" r="2.6" fill={AMBER} />
        <line x1="8" y1="10" x2="18" y2="9" stroke={TEAL} strokeWidth="0.8" opacity="0.4" />
        <line x1="18" y1="9" x2="16" y2="18" stroke={TEAL} strokeWidth="0.8" opacity="0.4" />
      </svg>
      <span style={{ fontFamily: "var(--font-display)", fontWeight: 700, fontSize: 19,
                     letterSpacing: "-0.03em" }}>
        lacuna
      </span>
    </Link>
  );
}
