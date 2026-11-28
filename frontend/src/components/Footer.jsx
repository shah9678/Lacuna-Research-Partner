import { Link } from "react-router-dom";
import Logo from "./Logo";

export default function Footer() {
  const col = (title, links) => (
    <div>
      <div className="mono faint" style={{ fontSize: 11, letterSpacing: ".16em", marginBottom: 14 }}>{title}</div>
      <div style={{ display: "grid", gap: 9 }}>
        {links.map(([href, label]) =>
          href.startsWith("/") ? <Link key={label} to={href} className="dim" style={{ fontSize: 14 }}>{label}</Link>
            : <a key={label} href={href} className="dim" style={{ fontSize: 14 }}
                 {...(href.startsWith("http") ? { target: "_blank", rel: "noreferrer" } : {})}>{label}</a>)}
      </div>
    </div>
  );
  return (
    <footer style={{ borderTop: "1px solid var(--line)", padding: "64px 0 40px", marginTop: 40 }}>
      <div className="container">
        <div className="grid-4" style={{ gridTemplateColumns: "1.4fr 1fr 1fr 1fr", gap: 32, marginBottom: 48 }}>
          <div>
            <Logo />
            <p className="dim" style={{ fontSize: 14, marginTop: 16, maxWidth: 280 }}>
              <span className="serif" style={{ fontSize: 17, color: "var(--ink)" }}>lacuna</span>{" "}
              <span className="faint">(n.)</span> — a gap; the missing part. The space where the next result lives.
            </p>
          </div>
          {col("PRODUCT", [["/#loop", "How it works"], ["/#output", "Output Mode"], ["/#pricing", "Pricing"], ["/auth", "Try the demo"]])}
          {col("OPEN SOURCES", [["https://openalex.org", "OpenAlex"], ["https://www.semanticscholar.org", "Semantic Scholar"], ["https://europepmc.org", "Europe PMC"], ["https://arxiv.org", "arXiv"]])}
          {col("PRINCIPLES", [["/#faq", "Open data first"], ["/#faq", "Transparent credits"], ["/#faq", "Honest confidence"]])}
        </div>
        <hr className="divider" />
        <div className="between wrap" style={{ paddingTop: 24 }}>
          <span className="mono faint" style={{ fontSize: 12 }}>© {new Date().getFullYear()} Lacuna · built on open scholarly infrastructure</span>
          <span className="mono faint" style={{ fontSize: 12 }}>v0.2 · frontier atlas</span>
        </div>
      </div>
    </footer>
  );
}
