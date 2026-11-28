"""Registry of open scholarly sources: display metadata + enablement.

Order matters: it is the default federation order, and when two sources return
the same work the earlier one becomes the merged record's primary ``source``.
"""
from __future__ import annotations

from ..config import get_settings

_SOURCES: list[dict] = [
    {
        "id": "openalex", "name": "OpenAlex", "short": "OA",
        "description": "Fully open index of scholarly works, authors, venues and "
                       "concepts across every discipline (successor to Microsoft Academic).",
        "homepage": "https://openalex.org", "coverage": "250M+ works, all fields",
        "key_setting": None,
    },
    {
        "id": "semantic_scholar", "name": "Semantic Scholar", "short": "S2",
        "description": "AI2's open research graph with citation counts and open-access "
                       "PDF links; strongest in CS and biomedicine.",
        "homepage": "https://www.semanticscholar.org", "coverage": "200M+ papers",
        "key_setting": None,  # optional key raises the rate limit
    },
    {
        "id": "arxiv", "name": "arXiv", "short": "aX",
        "description": "Open-access preprints in physics, mathematics, computer science, "
                       "quantitative biology, statistics, EESS and economics.",
        "homepage": "https://arxiv.org", "coverage": "2.4M+ preprints",
        "key_setting": None,
    },
    {
        "id": "europepmc", "name": "Europe PMC", "short": "EP",
        "description": "Life-science literature: PubMed/MEDLINE abstracts, PMC full text, "
                       "and preprints from bioRxiv, medRxiv and others (the route to "
                       "bioRxiv/medRxiv, which have no search API of their own).",
        "homepage": "https://europepmc.org", "coverage": "45M+ abstracts & preprints",
        "key_setting": None,
    },
    {
        "id": "crossref", "name": "Crossref", "short": "CR",
        "description": "Open metadata for DOI-registered journal articles, books and "
                       "proceedings from 20k+ publishers.",
        "homepage": "https://www.crossref.org", "coverage": "160M+ DOI records",
        "key_setting": None,
    },
    {
        "id": "doaj", "name": "DOAJ", "short": "DJ",
        "description": "Directory of Open Access Journals: peer-reviewed articles from "
                       "vetted fully open-access journals.",
        "homepage": "https://doaj.org", "coverage": "10M+ OA articles",
        "key_setting": None,
    },
    {
        "id": "core", "name": "CORE", "short": "CO",
        "description": "Aggregates open-access papers from thousands of institutional "
                       "repositories and journals, often with full text. Needs a free API key.",
        "homepage": "https://core.ac.uk", "coverage": "300M+ records, 36M+ full texts",
        "key_setting": "core_api_key",
    },
]

SOURCE_IDS: list[str] = [s["id"] for s in _SOURCES]


def _enabled(meta: dict) -> bool:
    key = meta.get("key_setting")
    return not key or bool(getattr(get_settings(), key, ""))


def list_sources() -> list[dict]:
    """Public metadata for GET /research/sources."""
    return [
        {
            "id": s["id"], "name": s["name"], "short": s["short"],
            "description": s["description"], "homepage": s["homepage"],
            "coverage": s["coverage"], "needs_key": bool(s.get("key_setting")),
            "enabled": _enabled(s),
        }
        for s in _SOURCES
    ]


def enabled_source_ids() -> list[str]:
    return [s["id"] for s in _SOURCES if _enabled(s)]
