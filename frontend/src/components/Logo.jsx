import { Link } from "react-router-dom";

/** Wordmark: "lacuna" — a gap. The amber core is the gap itself.
 *  SVG presentation attributes don't resolve CSS var(), so colors are literal. */
export function LogoMark({ size = 28 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true">
      <defs>
        <radialGradient id="lm-core">
          <stop offset="0" stopColor="#FFE0A0" />
          <stop offset="1" stopColor="#F5B642" />
        </radialGradient>
        <linearGradient id="lm-ring" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#35E0C4" />
          <stop offset="1" stopColor="#8B7CFF" />
        </linearGradient>
      </defs>
      <circle cx="14" cy="14" r="12" fill="none" stroke="url(#lm-ring)" strokeWidth="1.4" opacity="0.7" />
      <line x1="8.5" y1="10.5" x2="19.5" y2="9" stroke="#35E0C4" strokeWidth="0.9" opacity="0.5" />
      <line x1="19.5" y1="9" x2="17.5" y2="19.5" stroke="#35E0C4" strokeWidth="0.9" opacity="0.5" />
      <circle cx="8.5" cy="10.5" r="2.1" fill="#35E0C4" />
      <circle cx="19.5" cy="9" r="2.1" fill="#35E0C4" />
      <circle cx="17.5" cy="19.5" r="2.1" fill="#6FB7FF" />
      <circle cx="14" cy="14" r="5" fill="#F5B642" opacity="0.18" />
      <circle cx="14" cy="14" r="2.8" fill="url(#lm-core)" />
    </svg>
  );
}

export default function Logo({ to = "/" }) {
  return (
    <Link to={to} aria-label="Lacuna home" style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
      <LogoMark />
      <span style={{ fontFamily: "var(--font-display)", fontWeight: 700, fontSize: 20, letterSpacing: "-0.035em" }}>
        lacuna
      </span>
    </Link>
  );
}
