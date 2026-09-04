"""Federated discovery across arXiv, OpenAlex and PubMed.

Three sources, queried concurrently, merged into one deduplicated corpus.

Deduplication matters more than it sounds. The same paper routinely appears as
an arXiv preprint, an OpenAlex record and a PubMed entry; leaving all three in
puts three points where one belongs, which manufactures a dense cluster and, by
consequence, a fake void beside it. The gap map's input has to be a set of
distinct works or its output is noise.

Merging is preferred to discarding: arXiv has the cleanest abstract, OpenAlex
has citations and references, PubMed has MeSH terms and the PMC id that unlocks
full text. Keeping the best field from each gives a richer record than any
single source returns.
"""
from __future__ import annotations

import asyncio
import logging
import re
import unicodedata

from ..config import get_settings
from .arxiv import ArxivProvider
from .base import PaperResult
from .openalex import OpenAlexProvider
from .pubmed import PubMedProvider

log = logging.getLogger(__name__)
settings = get_settings()

# Preferred source per field, best first. Reflects what each API is actually
# good at rather than an arbitrary precedence order.
_SOURCE_RANK = {"openalex": 0, "pubmed": 1, "arxiv": 2}


def normalise_doi(doi: str) -> str:
    doi = (doi or "").strip().lower()
    doi = re.sub(r"^(https?://)?(dx\.)?doi\.org/", "", doi)
    return doi.removeprefix("doi:")


def title_key(title: str) -> str:
    """A fingerprint that survives punctuation, casing and LaTeX residue."""
    text = unicodedata.normalize("NFKD", title or "").encode("ascii", "ignore").decode()
    text = re.sub(r"[^a-z0-9 ]+", " ", text.lower())
    return " ".join(text.split())


def _merge(primary: PaperResult, secondary: PaperResult) -> PaperResult:
    """Fill blanks in `primary` from `secondary`; never overwrite real values."""
    merged = dict(primary)
    for key, value in secondary.items():
        existing = merged.get(key)
        if value in (None, "", 0, [], {}) :
            continue
        if existing in (None, "", 0, [], {}):
            merged[key] = value
        elif key == "abstract" and len(str(value)) > len(str(existing)) * 1.3:
            # A markedly fuller abstract is worth taking; a marginally longer
            # one is usually just boilerplate the other source stripped.
            merged[key] = value
    also = set(merged.get("also_in") or []) | {secondary.get("source", "")}
    merged["also_in"] = sorted(a for a in also if a and a != merged.get("source"))
    return merged  # type: ignore[return-value]


def deduplicate(papers: list[PaperResult]) -> list[PaperResult]:
    """Collapse the same work appearing under several sources into one record."""
    by_doi: dict[str, int] = {}
    by_title: dict[str, int] = {}
    out: list[PaperResult] = []

    for paper in sorted(papers, key=lambda p: _SOURCE_RANK.get(p.get("source", ""), 9)):
        doi = normalise_doi(paper.get("doi", ""))
        tkey = title_key(paper.get("title", ""))
        if len(tkey) < 12:      # too short to fingerprint safely
            tkey = ""

        index = by_doi.get(doi) if doi else None
        if index is None and tkey:
            index = by_title.get(tkey)

        if index is None:
            out.append(paper)
            index = len(out) - 1
        else:
            out[index] = _merge(out[index], paper)

        if doi:
            by_doi.setdefault(doi, index)
        if tkey:
            by_title.setdefault(tkey, index)

    return out


class FederatedDiscovery:
    """Query every enabled source at once and return one clean corpus."""

    def __init__(self):
        self.providers = []
        if settings.enable_openalex:
            self.providers.append(OpenAlexProvider())
        if settings.enable_pubmed:
            self.providers.append(PubMedProvider())
        if settings.enable_arxiv:
            self.providers.append(ArxivProvider())

    async def search(self, query: str, limit: int = 15) -> dict:
        """Returns the merged corpus plus per-source counts, so the UI can be
        honest about which databases actually answered."""
        results = await asyncio.gather(
            *(p.search_papers(query, limit) for p in self.providers),
            return_exceptions=True,
        )

        collected: list[PaperResult] = []
        per_source: dict[str, int] = {}
        errors: list[str] = []
        for provider, outcome in zip(self.providers, results, strict=True):
            if isinstance(outcome, Exception):
                log.warning("%s failed: %s", provider.name, outcome)
                errors.append(provider.name)
                per_source[provider.name] = 0
                continue
            per_source[provider.name] = len(outcome)
            collected.extend(outcome)

        merged = deduplicate(collected)
        merged.sort(key=lambda p: (-(p.get("citation_count") or 0), -(p.get("year") or 0)))

        retracted = [p for p in merged if p.get("is_retracted")]
        return {
            "papers": merged[: limit * 2],
            "per_source": per_source,
            "raw_count": len(collected),
            "deduplicated_count": len(merged),
            "duplicates_removed": len(collected) - len(merged),
            "retracted_excluded": len(retracted),
            "sources_unavailable": errors,
        }
