"""DOAJ — Directory of Open Access Journals (10M+ peer-reviewed OA articles).

API: https://doaj.org/api/search/articles/{query}  No key. Every result is
open access.
"""
from __future__ import annotations

from urllib.parse import quote

from ._common import client, format_authors, make_paper, safe, to_int
from .base import PaperResult

_API = "https://doaj.org/api/search/articles/"


def parse(data: dict) -> list[PaperResult]:
    out: list[PaperResult] = []
    for r in data.get("results") or []:
        b = r.get("bibjson") or {}
        if not b.get("title"):
            continue
        doi = next((i.get("id") for i in (b.get("identifier") or [])
                    if (i.get("type") or "").lower() == "doi" and i.get("id")), "")
        url, pdf = "", ""
        for link in b.get("link") or []:
            if (link.get("type") or "").lower() != "fulltext" or not link.get("url"):
                continue
            if (link.get("content_type") or "").lower() == "pdf":
                pdf = pdf or link["url"]
            url = url or link["url"]
        out.append(make_paper(
            source="doaj", native_id=r.get("id") or "", title=b["title"],
            authors=format_authors([a.get("name") or "" for a in (b.get("author") or [])]),
            year=to_int(b.get("year")),
            url=url or f"https://doaj.org/article/{r.get('id', '')}",
            abstract=" ".join((b.get("abstract") or "").split()),
            topics=list(b.get("keywords") or []), doi=doi,
            venue=(b.get("journal") or {}).get("title") or "",
            pdf_url=pdf, open_access=True,
        ))
    return out


async def fetch(query: str, limit: int = 10) -> list[PaperResult]:
    params = {"page": 1, "pageSize": max(1, min(limit, 100))}
    async with client() as c:
        resp = await c.get(_API + quote(query, safe=""), params=params)
        resp.raise_for_status()
        return parse(resp.json())[:limit]


search_papers = safe(fetch)
