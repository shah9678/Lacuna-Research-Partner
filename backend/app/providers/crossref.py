"""Crossref — the DOI registration agency's open metadata (150M+ records).

API: https://api.crossref.org/works?query=...  No key. Adding ``mailto``
(CROSSREF_MAILTO) routes requests to the "polite" pool. Abstracts arrive as
JATS XML and are stripped to plain text. No PDF links are taken from Crossref
(they frequently point at paywalled publisher copies).
"""
from __future__ import annotations

from ..config import get_settings
from ._common import client, format_authors, make_paper, safe, strip_tags
from .base import PaperResult

_API = "https://api.crossref.org/works"
_SELECT = ("DOI,title,author,issued,published,container-title,abstract,"
           "is-referenced-by-count,URL,subject,type")


def _year(item: dict) -> int:
    for key in ("issued", "published", "published-print", "published-online"):
        parts = ((item.get(key) or {}).get("date-parts") or [[None]])[0]
        if parts and parts[0]:
            return int(parts[0])
    return 0


def _name(a: dict) -> str:
    if a.get("name"):
        return a["name"]
    return " ".join(x for x in (a.get("given"), a.get("family")) if x)


def parse(data: dict) -> list[PaperResult]:
    out: list[PaperResult] = []
    for it in (data.get("message") or {}).get("items") or []:
        title = " ".join(it.get("title") or [])
        if not title:
            continue
        out.append(make_paper(
            source="crossref", native_id=it.get("DOI") or "", title=strip_tags(title),
            authors=format_authors([_name(a) for a in (it.get("author") or [])]),
            year=_year(it), url=it.get("URL") or "",
            abstract=strip_tags(it.get("abstract")), topics=list(it.get("subject") or []),
            doi=it.get("DOI") or "", venue=" ".join((it.get("container-title") or [])[:1]),
            citations=it.get("is-referenced-by-count") or 0,
        ))
    return out


async def fetch(query: str, limit: int = 10) -> list[PaperResult]:
    params = {"query": query, "rows": max(1, min(limit, 100)), "select": _SELECT}
    mailto = get_settings().crossref_mailto
    if mailto:
        params["mailto"] = mailto
    async with client() as c:
        resp = await c.get(_API, params=params)
        resp.raise_for_status()
        return parse(resp.json())[:limit]


search_papers = safe(fetch)
