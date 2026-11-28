"""Europe PMC — life-science literature: PubMed/MEDLINE, PMC full text and
preprints (bioRxiv, medRxiv, Research Square, ...). bioRxiv/medRxiv have no
keyword-search API of their own, so they are reached through here.

API: https://www.ebi.ac.uk/europepmc/webservices/rest/search  No key.
"""
from __future__ import annotations

from ._common import client, format_authors, make_paper, safe, strip_tags, to_int
from .base import PaperResult

_API = "https://www.ebi.ac.uk/europepmc/webservices/rest/search"


def _authors(r: dict) -> str:
    names = [a.get("fullName") for a in ((r.get("authorList") or {}).get("author") or [])
             if a.get("fullName")]
    if names:
        return format_authors(names)
    s = (r.get("authorString") or "").rstrip(".")
    parts = [x.strip() for x in s.split(",") if x.strip()]
    return format_authors(parts)


def parse(data: dict) -> list[PaperResult]:
    out: list[PaperResult] = []
    for r in (data.get("resultList") or {}).get("result") or []:
        if not r.get("title"):
            continue
        src, rid = r.get("source") or "MED", r.get("id") or ""
        venue = (((r.get("journalInfo") or {}).get("journal") or {}).get("title")
                 or (r.get("bookOrReportDetails") or {}).get("publisher") or "")
        if src == "PPR" and venue:
            venue = f"{venue} (preprint)"
        elif src == "PPR":
            venue = "Preprint"
        is_oa = r.get("isOpenAccess") == "Y" or r.get("inEPMC") == "Y"
        pdf = ""
        for u in ((r.get("fullTextUrlList") or {}).get("fullTextUrl") or []):
            if u.get("documentStyle") == "pdf" and u.get("availabilityCode") in ("OA", "F"):
                pdf = u.get("url") or ""
                break
        if not pdf and r.get("pmcid") and is_oa:
            pdf = f"https://europepmc.org/articles/{r['pmcid']}?pdf=render"
        topics = list((r.get("keywordList") or {}).get("keyword") or [])
        if not topics:
            topics = [m.get("descriptorName") for m in
                      ((r.get("meshHeadingList") or {}).get("meshHeading") or [])[:5]]
        out.append(make_paper(
            source="europepmc", native_id=f"{src}/{rid}", title=strip_tags(r["title"]).rstrip("."),
            authors=_authors(r), year=to_int(r.get("pubYear")),
            url=f"https://europepmc.org/article/{src}/{rid}",
            abstract=strip_tags(r.get("abstractText")), topics=topics,
            doi=r.get("doi") or "", venue=venue, citations=to_int(r.get("citedByCount")),
            pdf_url=pdf, open_access=is_oa,
        ))
    return out


async def fetch(query: str, limit: int = 10) -> list[PaperResult]:
    params = {"query": query, "format": "json", "resultType": "core",
              "pageSize": max(1, min(limit, 100))}
    async with client() as c:
        resp = await c.get(_API, params=params)
        resp.raise_for_status()
        return parse(resp.json())[:limit]


search_papers = safe(fetch)
