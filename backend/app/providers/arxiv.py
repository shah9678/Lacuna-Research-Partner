"""arXiv discovery via the public Atom API.

The offline "sample" this module used to fall back to is gone. It invented five
papers per query — plausible titles, invented authors, and arXiv IDs like
2401.00001 that resolve to real but entirely unrelated work — and returned them
as search results whenever the network hiccuped. A user could have cited a paper
that does not exist. An empty list and a visible error is the only acceptable
behaviour for a tool whose output ends up in a bibliography.
"""
from __future__ import annotations

import logging
import xml.etree.ElementTree as ET

from ..config import get_settings
from . import http
from .base import PaperResult

log = logging.getLogger(__name__)
settings = get_settings()

_ARXIV_API = "https://export.arxiv.org/api/query"
_NS = {"a": "http://www.w3.org/2005/Atom", "arxiv": "http://arxiv.org/schemas/atom"}


def _year_from(text: str) -> int:
    try:
        return int(text[:4])
    except (ValueError, TypeError):
        return 0


class ArxivProvider:
    name = "arxiv"

    async def search_papers(self, query: str, limit: int = 10) -> list[PaperResult]:
        params = {
            "search_query": f"all:{query}",
            "start": 0,
            "max_results": min(max(limit, 1), 50),
            "sortBy": "relevance",
        }
        try:
            resp = await http.get(_ARXIV_API, params=params)
            return self._parse(resp.text)
        except Exception as exc:
            log.warning("arXiv search failed: %s", exc)
            return []

    def _parse(self, xml_text: str) -> list[PaperResult]:
        root = ET.fromstring(xml_text)
        out: list[PaperResult] = []
        for entry in root.findall("a:entry", _NS):
            eid = (entry.findtext("a:id", "", _NS) or "").rsplit("/", 1)[-1]
            title = " ".join((entry.findtext("a:title", "", _NS) or "").split())
            summary = " ".join((entry.findtext("a:summary", "", _NS) or "").split())
            authors = ", ".join(
                a.findtext("a:name", "", _NS) or "" for a in entry.findall("a:author", _NS)
            )
            doi = entry.findtext("arxiv:doi", "", _NS) or ""
            journal = entry.findtext("arxiv:journal_ref", "", _NS) or ""
            topics = [
                c.attrib.get("term", "")
                for c in entry.findall("a:category", _NS)
                if c.attrib.get("term")
            ]
            out.append(PaperResult(
                external_id=eid,
                doi=doi,
                title=title,
                authors=authors,
                year=_year_from(entry.findtext("a:published", "", _NS) or ""),
                source="arxiv",
                url=f"https://arxiv.org/abs/{eid}",
                abstract=summary,
                topics=topics[:4],
                venue=journal or "arXiv preprint",
                is_open_access=True,
                pdf_url=f"https://arxiv.org/pdf/{eid}",
            ))
        return out
