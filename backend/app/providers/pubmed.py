"""PubMed via NCBI E-utilities — free, no key, 37M biomedical records.

Biology and medicine were entirely absent from the original arXiv-only build,
which is the half of research with the largest grant budgets. E-utilities asks
for no more than three requests per second without a key; the two calls per
search here stay comfortably inside that.
"""
from __future__ import annotations

import logging
import xml.etree.ElementTree as ET

from ..config import get_settings
from . import http
from .base import PaperResult

log = logging.getLogger(__name__)
settings = get_settings()

_ESEARCH = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi"
_EFETCH = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi"


def _text(node: ET.Element | None) -> str:
    if node is None:
        return ""
    return " ".join("".join(node.itertext()).split())


def _parse_article(article: ET.Element) -> PaperResult | None:
    citation = article.find("MedlineCitation")
    if citation is None:
        return None
    pmid = _text(citation.find("PMID"))
    art = citation.find("Article")
    if art is None:
        return None

    # Structured abstracts arrive as several labelled sections.
    chunks = []
    for section in art.findall(".//Abstract/AbstractText"):
        label = section.attrib.get("Label", "")
        body = _text(section)
        chunks.append(f"{label}: {body}" if label else body)
    abstract = " ".join(c for c in chunks if c)

    authors = ", ".join(
        f"{_text(a.find('ForeName'))} {_text(a.find('LastName'))}".strip()
        for a in art.findall(".//AuthorList/Author")[:12]
        if a.find("LastName") is not None
    )

    year = 0
    for path in (".//Journal/JournalIssue/PubDate/Year", ".//PubDate/MedlineDate"):
        raw = _text(art.find(path))
        if raw[:4].isdigit():
            year = int(raw[:4])
            break

    doi, pmcid = "", ""
    for other in article.findall(".//ArticleIdList/ArticleId"):
        kind = other.attrib.get("IdType")
        if kind == "doi":
            doi = _text(other)
        elif kind == "pmc":
            pmcid = _text(other)

    retracted = any(
        "Retract" in (p.attrib.get("PublicationType", "") or _text(p))
        for p in art.findall(".//PublicationTypeList/PublicationType")
    )

    return PaperResult(
        external_id=f"pmid:{pmid}",
        doi=doi,
        title=_text(art.find("ArticleTitle")),
        authors=authors,
        year=year,
        source="pubmed",
        url=f"https://pubmed.ncbi.nlm.nih.gov/{pmid}/",
        abstract=abstract,
        topics=[
            _text(m.find("DescriptorName"))
            for m in citation.findall(".//MeshHeadingList/MeshHeading")[:4]
        ],
        venue=_text(art.find(".//Journal/Title")),
        pmcid=pmcid,
        is_retracted=retracted,
    )


class PubMedProvider:
    name = "pubmed"

    async def search_papers(self, query: str, limit: int = 15) -> list[PaperResult]:
        try:
            found = await http.get(_ESEARCH, params={
                "db": "pubmed", "term": query, "retmax": min(max(limit, 1), 50),
                "retmode": "json", "sort": "relevance",
            })
            ids = found.json().get("esearchresult", {}).get("idlist", [])
            if not ids:
                return []

            detail = await http.get(_EFETCH, params={
                "db": "pubmed", "id": ",".join(ids), "retmode": "xml",
            })
            root = ET.fromstring(detail.text)
        except Exception as exc:
            log.warning("PubMed search failed: %s", exc)
            return []

        papers = [_parse_article(a) for a in root.findall(".//PubmedArticle")]
        return [p for p in papers if p and p["title"]]
