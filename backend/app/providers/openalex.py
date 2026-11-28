"""OpenAlex — free, open catalogue of the global research system (250M+ works).

API: https://api.openalex.org/works?search=...  No key. Adding ``mailto``
(OPENALEX_MAILTO) joins the faster "polite pool".
"""
from __future__ import annotations

from ..config import get_settings
from ._common import client, format_authors, make_paper, safe
from .base import PaperResult

_API = "https://api.openalex.org/works"


def reconstruct_abstract(inv: dict | None) -> str:
    """Rebuild plain text from OpenAlex's ``abstract_inverted_index``."""
    if not inv:
        return ""
    positions: list[tuple[int, str]] = []
    for word, idxs in inv.items():
        for i in idxs or []:
            positions.append((i, word))
    return " ".join(w for _, w in sorted(positions))


def parse(data: dict) -> list[PaperResult]:
    out: list[PaperResult] = []
    for w in data.get("results") or []:
        title = w.get("title") or w.get("display_name") or ""
        if not title:
            continue
        loc = w.get("primary_location") or {}
        venue = ((loc.get("source") or {}).get("display_name")) or ""
        oa = w.get("open_access") or {}
        best = w.get("best_oa_location") or {}
        topics = [k.get("display_name") for k in (w.get("keywords") or [])]
        if not topics:
            topics = [c.get("display_name") for c in (w.get("concepts") or [])[:5]]
        if not topics:
            topics = [t.get("display_name") for t in (w.get("topics") or [])[:4]]
        native = str(w.get("id") or "").rsplit("/", 1)[-1]
        out.append(make_paper(
            source="openalex", native_id=native, title=title,
            authors=format_authors([((a.get("author") or {}).get("display_name") or "")
                                    for a in (w.get("authorships") or [])]),
            year=w.get("publication_year") or 0,
            url=w.get("doi") or loc.get("landing_page_url") or w.get("id") or "",
            abstract=reconstruct_abstract(w.get("abstract_inverted_index")),
            topics=topics, doi=w.get("doi") or "", venue=venue,
            citations=w.get("cited_by_count") or 0,
            pdf_url=best.get("pdf_url") or (oa.get("oa_url") if oa.get("is_oa") else "") or "",
            open_access=bool(oa.get("is_oa")),
        ))
    return out


async def fetch(query: str, limit: int = 10) -> list[PaperResult]:
    params = {"search": query, "per-page": max(1, min(limit, 50))}
    mailto = get_settings().openalex_mailto
    if mailto:
        params["mailto"] = mailto
    async with client() as c:
        resp = await c.get(_API, params=params)
        resp.raise_for_status()
        return parse(resp.json())[:limit]


search_papers = safe(fetch)
