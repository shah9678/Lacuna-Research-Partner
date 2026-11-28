/** Open literature sources Lacuna reads. The backend's GET /research/sources is
 *  the source of truth; this list is the offline fallback and supplies colors. */
export const SOURCE_COLORS = {
  openalex: "#6FB7FF",
  semantic_scholar: "#8B7CFF",
  crossref: "#F5B642",
  europepmc: "#5BE49B",
  arxiv: "#FF7EA8",
  doaj: "#35E0C4",
  core: "#FF9F6B",
  web: "#9AA6C6",
};

export const FALLBACK_SOURCES = [
  { id: "openalex", name: "OpenAlex", short: "OA", coverage: "250M+ works", description: "The open catalog of the world's scholarly works, authors and institutions.", homepage: "https://openalex.org", needs_key: false, enabled: true },
  { id: "semantic_scholar", name: "Semantic Scholar", short: "S2", coverage: "200M+ papers", description: "AI-powered academic graph with citation counts and influential citations.", homepage: "https://www.semanticscholar.org", needs_key: false, enabled: true },
  { id: "crossref", name: "Crossref", short: "CR", coverage: "150M+ DOIs", description: "The DOI registry — authoritative metadata straight from publishers.", homepage: "https://www.crossref.org", needs_key: false, enabled: true },
  { id: "europepmc", name: "Europe PMC", short: "PM", coverage: "PubMed + preprints", description: "Life-science literature incl. PubMed, PMC and bioRxiv/medRxiv preprints.", homepage: "https://europepmc.org", needs_key: false, enabled: true },
  { id: "arxiv", name: "arXiv", short: "aX", coverage: "2.5M+ preprints", description: "Open preprints across physics, CS, math, stats, biology and more.", homepage: "https://arxiv.org", needs_key: false, enabled: true },
  { id: "doaj", name: "DOAJ", short: "DJ", coverage: "10M+ OA articles", description: "Directory of Open Access Journals — peer-reviewed and free to read.", homepage: "https://doaj.org", needs_key: false, enabled: true },
  { id: "core", name: "CORE", short: "CO", coverage: "300M+ OA records", description: "The world's largest aggregator of open-access research papers.", homepage: "https://core.ac.uk", needs_key: true, enabled: false },
];

export const colorFor = (id) => SOURCE_COLORS[id] || "#9AA6C6";

export const nameFor = (id, list = FALLBACK_SOURCES) =>
  list.find((s) => s.id === id)?.name || (id || "source").replace(/_/g, " ");

/** Monogram badge — we don't use third-party logos. */
export function SourceMark({ source, size = 34 }) {
  const c = colorFor(source.id);
  return (
    <span aria-hidden="true" style={{
      width: size, height: size, borderRadius: size * 0.3, flex: "none",
      display: "inline-grid", placeItems: "center",
      fontFamily: "var(--font-mono)", fontSize: size * 0.36, fontWeight: 500,
      color: c, background: `${c}14`, border: `1px solid ${c}55`,
      boxShadow: `0 0 24px -8px ${c}`,
    }}>
      {source.short || source.name?.slice(0, 2)}
    </span>
  );
}

export function SourceTag({ id, list }) {
  const c = colorFor(id);
  return (
    <span className="tag" style={{ color: c, borderColor: `${c}44`, background: `${c}12` }}>
      <span style={{ width: 6, height: 6, borderRadius: 6, background: c }} />
      {nameFor(id, list)}
    </span>
  );
}
