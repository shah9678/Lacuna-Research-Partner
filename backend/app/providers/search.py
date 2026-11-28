"""General web search / scraping. Stub by default; SerpAPI when configured.

Swap in any provider (SerpAPI, Bing, Brave, your own scraper) by implementing
`search_web`. Respect each source's terms of service and robots.txt when you do.
"""
from __future__ import annotations

import httpx

from ..config import get_settings
from .base import WebResult

settings = get_settings()


class StubSearchProvider:
    async def search_web(self, query: str, limit: int = 8) -> list[WebResult]:
        return [
            WebResult(
                title=f"{query} — overview and recent work",
                url="https://example.org/overview",
                snippet=f"A high-level orientation to {query}, linking primary sources "
                        "and noting where the community disagrees.",
                source="web",
            ),
            WebResult(
                title=f"Open datasets for {query}",
                url="https://example.org/datasets",
                snippet=f"Curated datasets relevant to {query}, with licensing notes.",
                source="web",
            ),
            WebResult(
                title=f"Lab notebook: what didn't work in {query}",
                url="https://example.org/negative-results",
                snippet="Negative results and dead ends — often the most useful signal "
                        "for spotting a real gap.",
                source="web",
            ),
        ][:limit]


class SerpApiSearchProvider:
    async def search_web(self, query: str, limit: int = 8) -> list[WebResult]:
        if not settings.serpapi_key:
            return await StubSearchProvider().search_web(query, limit)
        params = {"q": query, "api_key": settings.serpapi_key, "num": limit, "engine": "google"}
        try:
            async with httpx.AsyncClient(timeout=15) as client:
                resp = await client.get("https://serpapi.com/search", params=params)
                resp.raise_for_status()
                data = resp.json()
            return [
                WebResult(
                    title=r.get("title", ""),
                    url=r.get("link", ""),
                    snippet=r.get("snippet", ""),
                    source="google",
                )
                for r in data.get("organic_results", [])[:limit]
            ]
        except Exception:
            return await StubSearchProvider().search_web(query, limit)


def get_search_provider():
    if settings.search_provider == "serpapi":
        return SerpApiSearchProvider()
    return StubSearchProvider()
