"""OpenAlex — 250M+ works across every field, free, no key.

This is the backbone of discovery. arXiv alone excluded biology, medicine,
chemistry and the social sciences, which is where most grant money lives.

OpenAlex also supplies two things arXiv cannot, both of which the gap map needs:
citation counts (is this region quiet or merely new?) and a retraction flag.
"""
from __future__ import annotations

import logging

from ..config import get_settings
from . import http
from .base import PaperResult

log = logging.getLogger(__name__)
settings = get_settings()

_API = "https://api.openalex.org/works"


def reconstruct_abstract(inverted_index: dict | None) -> str:
    """OpenAlex ships abstracts as {word: [positions]} for copyright reasons."""
    if not inverted_index:
        return ""
    length = max((p for positions in inverted_index.values() for p in positions), default=-1) + 1
    words = [""] * length
    for word, positions in inverted_index.items():
        for position in positions:
            if 0 <= position < length:
                words[position] = word
    return " ".join(w for w in words if w).strip()


def _authors(work: dict, limit: int = 12) -> str:
    names = [
        (a.get("author") or {}).get("display_name", "")
        for a in (work.get("authorships") or [])[:limit]
    ]
    return ", ".join(n for n in names if n)


def _venue(work: dict) -> str:
    source = ((work.get("primary_location") or {}).get("source") or {})
    return source.get("display_name") or ""


def _best_url(work: dict) -> str:
    oa = (work.get("best_oa_location") or {})
    return (
        oa.get("landing_page_url")
        or (work.get("primary_location") or {}).get("landing_page_url")
        or work.get("doi")
        or work.get("id")
        or ""
    )


def _to_paper(work: dict) -> PaperResult:
    doi = (work.get("doi") or "").replace("https://doi.org/", "")
    oa = work.get("open_access") or {}
    return PaperResult(
        external_id=(work.get("id") or "").rsplit("/", 1)[-1],
        doi=doi,
        title=work.get("display_name") or work.get("title") or "",
        authors=_authors(work),
        year=int(work.get("publication_year") or 0),
        source="openalex",
        url=_best_url(work),
        abstract=reconstruct_abstract(work.get("abstract_inverted_index")),
        topics=[
            t.get("display_name", "")
            for t in (work.get("topics") or [])[:4]
            if t.get("display_name")
        ],
        venue=_venue(work),
        citation_count=int(work.get("cited_by_count") or 0),
        is_retracted=bool(work.get("is_retracted")),
        is_open_access=bool(oa.get("is_oa")),
    )


_FIELDS = ",".join([
    "id", "doi", "display_name", "publication_year", "cited_by_count",
    "authorships", "abstract_inverted_index", "primary_location", "topics",
    "is_retracted", "open_access", "best_oa_location", "type",
])


class OpenAlexProvider:
    name = "openalex"

    async def search_papers(self, query: str, limit: int = 15) -> list[PaperResult]:
        params = {
            "search": query,
            "per-page": min(max(limit, 1), 50),
            "select": _FIELDS,
            # Reviews and editorials crowd out primary research and distort the
            # density map — a survey sits in the centre of everything.
            "filter": "type:article,is_retracted:false",
            "sort": "relevance_score:desc",
        }
        if settings.contact_email:
            params["mailto"] = settings.contact_email
        try:
            resp = await http.get(_API, params=params)
            data = resp.json()
        except Exception as exc:
            log.warning("OpenAlex search failed: %s", exc)
            return []
        return [_to_paper(w) for w in data.get("results", [])]
