"""CORE — aggregator of open-access research from repositories and journals
(300M+ metadata records, 36M+ full texts).

API: https://api.core.ac.uk/v3/search/works  Requires a free key
(CORE_API_KEY); the source is disabled and skipped without one.
"""
from __future__ import annotations

from ..config import get_settings
from ._common import client, format_authors, make_paper, safe, to_int
from .base import PaperResult

_API = "https://api.core.ac.uk/v3/search/works"


def parse(data: dict) -> list[PaperResult]:
    out: list[PaperResult] = []
    for r in data.get("results") or []:
        if not r.get("title"):
            continue
        rid = str(r.get("id") or "")
        journals = r.get("journals") or []
        venue = (journals[0].get("title") if journals else "") or r.get("publisher") or ""
        out.append(make_paper(
            source="core", native_id=rid, title=r["title"],
            authors=format_authors([a.get("name") or "" for a in (r.get("authors") or [])]),
            year=to_int(r.get("yearPublished")), url=f"https://core.ac.uk/works/{rid}",
            abstract=" ".join((r.get("abstract") or "").split()),
            topics=[t for t in (r.get("fieldOfStudy"),) if t], doi=r.get("doi") or "",
            venue=venue, citations=to_int(r.get("citationCount")),
            pdf_url=r.get("downloadUrl") or "", open_access=True,
        ))
    return out


async def fetch(query: str, limit: int = 10) -> list[PaperResult]:
    key = get_settings().core_api_key
    if not key:
        raise RuntimeError("CORE_API_KEY not configured")
    async with client({"Authorization": f"Bearer {key}"}) as c:
        resp = await c.get(_API, params={"q": query, "limit": max(1, min(limit, 100))})
        resp.raise_for_status()
        return parse(resp.json())[:limit]


search_papers = safe(fetch)
