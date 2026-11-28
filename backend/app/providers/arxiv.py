"""arXiv discovery via the public Atom API.

``fetch`` / ``search_papers`` return live arXiv results only. They do NOT fall
back to fake data on failure — the federated search decides when to use the
curated ``offline_sample`` (only when *every* source came back empty), so a
single arXiv outage never mixes demo data into real results.
"""
from __future__ import annotations

import re
import xml.etree.ElementTree as ET

from ._common import client, format_authors, make_paper, safe
from .base import PaperResult

_ARXIV_API = "https://export.arxiv.org/api/query"
_NS = {"a": "http://www.w3.org/2005/Atom", "arxiv": "http://arxiv.org/schemas/atom"}


def _year_from(text: str) -> int:
    try:
        return int(text[:4])
    except (ValueError, TypeError):
        return 0


def arxiv_doi(arxiv_id: str) -> str:
    """arXiv's DataCite DOI for an id (version suffix dropped)."""
    base = re.sub(r"v\d+$", "", arxiv_id.strip())
    return f"10.48550/arxiv.{base}".lower() if base else ""


def parse(xml_text: str) -> list[PaperResult]:
    root = ET.fromstring(xml_text)
    out: list[PaperResult] = []
    for entry in root.findall("a:entry", _NS):
        raw_id = (entry.findtext("a:id", "", _NS) or "").split("/abs/")[-1]
        if not raw_id:
            continue
        eid = re.sub(r"v\d+$", "", raw_id)
        title = entry.findtext("a:title", "", _NS) or ""
        summary = " ".join((entry.findtext("a:summary", "", _NS) or "").split())
        authors = format_authors(
            [a.findtext("a:name", "", _NS) or "" for a in entry.findall("a:author", _NS)])
        topics = [c.attrib.get("term", "") for c in entry.findall("a:category", _NS)
                  if c.attrib.get("term")]
        pdf = ""
        for link in entry.findall("a:link", _NS):
            if link.attrib.get("title") == "pdf" or link.attrib.get("type") == "application/pdf":
                pdf = link.attrib.get("href", "")
        out.append(make_paper(
            source="arxiv", native_id=eid, title=title, authors=authors,
            year=_year_from(entry.findtext("a:published", "", _NS) or ""),
            url=f"https://arxiv.org/abs/{eid}", abstract=summary, topics=topics[:4],
            # Published-version DOI if arXiv knows it, else arXiv's own DataCite DOI
            # (OpenAlex / Semantic Scholar index preprints under it → better de-dup).
            doi=entry.findtext("arxiv:doi", "", _NS) or arxiv_doi(eid),
            venue=entry.findtext("arxiv:journal_ref", "", _NS) or "arXiv",
            pdf_url=pdf or f"https://arxiv.org/pdf/{eid}", open_access=True,
        ))
    return out


def build_query(query: str) -> str:
    """AND the terms together (arXiv's default for bare terms is OR-like)."""
    terms = [re.sub(r"[^\w\-]", "", t) for t in query.split()]
    terms = [t for t in terms if t and t.upper() not in {"AND", "OR", "ANDNOT"}]
    return " AND ".join(f"all:{t}" for t in terms) or f"all:{query}"


async def fetch(query: str, limit: int = 10) -> list[PaperResult]:
    params = {"search_query": build_query(query), "start": 0,
              "max_results": limit, "sortBy": "relevance"}
    async with client({"Accept": "application/atom+xml"}) as c:
        resp = await c.get(_ARXIV_API, params=params)
        resp.raise_for_status()
    return parse(resp.text)[:limit]


search_papers = safe(fetch)


class ArxivProvider:
    """Back-compat class wrapper (live results only, never raises)."""

    async def search_papers(self, query: str, limit: int = 10) -> list[PaperResult]:
        return await search_papers(query, limit)

    @staticmethod
    def offline_sample(query: str, limit: int = 10) -> list[PaperResult]:
        return offline_sample(query, limit)


def offline_sample(query: str, limit: int = 10) -> list[PaperResult]:
    """Curated, clearly-demo results used only when every source is unreachable."""
    return _offline_sample(query, limit)


def _sample(eid: str, title: str, authors: str, year: int, abstract: str,
            topics: list[str]) -> PaperResult:
    return make_paper(source="arxiv", native_id=eid, title=title, authors=authors,
                      year=year, url=f"https://arxiv.org/abs/{eid}", abstract=abstract,
                      topics=topics, venue="arXiv (offline sample)", open_access=True)


def _offline_sample(query: str, limit: int) -> list[PaperResult]:
    base = [
        _sample("2401.00001", f"A survey of open problems in {query}",
                "A. Rivera, K. Osei", 2024,
                f"We review the landscape of {query}, catalogue unresolved "
                "questions, and identify where evidence is thin or contradictory.",
                ["cs.LG", "survey"]),
        _sample("2306.11223", f"Scaling behaviour in {query} under limited data",
                "M. Tan, P. Kowalski, L. Zhou", 2023,
                f"An empirical study of how {query} methods degrade as data shrinks, "
                "with a benchmark that few later works reuse.",
                ["cs.LG", "empirical"]),
        _sample("2205.09876", f"Theoretical limits of {query}", "R. Feld", 2022,
                f"We derive bounds for {query} and note the gap between theory "
                "and the regimes practitioners actually operate in.",
                ["stat.ML", "theory"]),
        _sample("2109.04455", f"Reproducibility of {query} results",
                "S. N’Diaye, T. Brooks", 2021,
                f"Replication of headline {query} claims; several fail to reproduce "
                "under mild distribution shift.",
                ["cs.LG", "reproducibility"]),
        _sample("2402.07711", f"Cross-domain transfer for {query}",
                "H. Park, D. Almeida", 2024,
                f"Whether {query} techniques transfer across domains — the paper "
                "raises the question but leaves biology and materials untested.",
                ["cs.LG", "transfer"]),
    ]
    return base[:limit]
