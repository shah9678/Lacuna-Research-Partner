"""Semantic Scholar Academic Graph — AI2's open paper index (200M+ papers).

API: https://api.semanticscholar.org/graph/v1/paper/search. Works keyless on a
shared, rate-limited pool; set SEMANTIC_SCHOLAR_API_KEY for a dedicated quota.
"""
from __future__ import annotations

import asyncio

from ..config import get_settings
from ._common import client, format_authors, make_paper, safe
from .arxiv import arxiv_doi
from .base import PaperResult

_API = "https://api.semanticscholar.org/graph/v1/paper/search"
_FIELDS = ("title,abstract,year,authors,venue,citationCount,externalIds,url,"
           "openAccessPdf,isOpenAccess,fieldsOfStudy,s2FieldsOfStudy")


def parse(data: dict) -> list[PaperResult]:
    out: list[PaperResult] = []
    for p in data.get("data") or []:
        if not p.get("title"):
            continue
        ext = p.get("externalIds") or {}
        doi = ext.get("DOI") or (arxiv_doi(ext["ArXiv"]) if ext.get("ArXiv") else "")
        topics = list(p.get("fieldsOfStudy") or [])
        for f in p.get("s2FieldsOfStudy") or []:
            cat = f.get("category")
            if cat and cat not in topics:
                topics.append(cat)
        pdf = (p.get("openAccessPdf") or {}).get("url") or ""
        out.append(make_paper(
            source="semantic_scholar", native_id=p.get("paperId") or "",
            title=p["title"],
            authors=format_authors([a.get("name") or "" for a in (p.get("authors") or [])]),
            year=p.get("year") or 0, url=p.get("url") or "",
            abstract=p.get("abstract") or "", topics=topics, doi=doi,
            venue=p.get("venue") or "", citations=p.get("citationCount") or 0,
            pdf_url=pdf, open_access=bool(p.get("isOpenAccess") or pdf),
        ))
    return out


async def fetch(query: str, limit: int = 10) -> list[PaperResult]:
    key = get_settings().semantic_scholar_api_key
    headers = {"x-api-key": key} if key else None
    params = {"query": query, "limit": max(1, min(limit, 100)), "fields": _FIELDS}
    async with client(headers) as c:
        resp = await c.get(_API, params=params)
        if resp.status_code == 429:  # keyless shared pool is often saturated: retry once
            await asyncio.sleep(1.5)
            resp = await c.get(_API, params=params)
        resp.raise_for_status()
        return parse(resp.json())[:limit]


search_papers = safe(fetch)
