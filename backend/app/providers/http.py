"""Shared HTTP behaviour for the discovery providers.

Every source here is a free public API run by someone else — arXiv, OpenAlex,
NCBI. Being a good citizen of them is not politeness, it is the difference
between a working product and an IP ban: arXiv's terms ask for one request every
three seconds, and NCBI throttles above three per second without a key.

The original code had neither rate limiting nor retry, so a burst of user
searches would silently start returning empty results, and (before the offline
sample was removed) fabricated papers instead.
"""
from __future__ import annotations

import asyncio
import logging
import random
import time

import httpx

from ..config import get_settings

log = logging.getLogger(__name__)
settings = get_settings()

# Minimum seconds between requests, per host. From each service's own terms.
RATE_LIMITS: dict[str, float] = {
    "export.arxiv.org": 3.0,
    "eutils.ncbi.nlm.nih.gov": 0.35,
    "www.ncbi.nlm.nih.gov": 0.35,
    "api.openalex.org": 0.1,
}

_RETRY_STATUS = {429, 500, 502, 503, 504}

_last_request: dict[str, float] = {}
_locks: dict[str, asyncio.Lock] = {}


def _lock_for(host: str) -> asyncio.Lock:
    if host not in _locks:
        _locks[host] = asyncio.Lock()
    return _locks[host]


async def _throttle(host: str) -> None:
    interval = RATE_LIMITS.get(host)
    if not interval:
        return
    async with _lock_for(host):
        elapsed = time.monotonic() - _last_request.get(host, 0.0)
        if elapsed < interval:
            await asyncio.sleep(interval - elapsed)
        _last_request[host] = time.monotonic()


async def get(url: str, params: dict | None = None, *, timeout: float = 20.0,
              attempts: int = 3, follow_redirects: bool = True) -> httpx.Response:
    """GET with per-host throttling and exponential backoff on transient failures.

    Honours a `Retry-After` header when the server sends one; otherwise backs off
    exponentially with jitter so concurrent users do not resynchronise into a
    thundering herd against a service doing us a favour by being free.
    """
    host = httpx.URL(url).host
    headers = {"User-Agent": settings.user_agent}
    last: Exception | None = None

    for attempt in range(attempts):
        await _throttle(host)
        try:
            async with httpx.AsyncClient(
                timeout=timeout, headers=headers, follow_redirects=follow_redirects
            ) as client:
                response = await client.get(url, params=params)
            if response.status_code in _RETRY_STATUS and attempt < attempts - 1:
                delay = _retry_delay(response, attempt)
                log.info("%s returned %s, retrying in %.1fs", host, response.status_code, delay)
                await asyncio.sleep(delay)
                continue
            response.raise_for_status()
            return response
        except httpx.HTTPStatusError as exc:
            last = exc
            if exc.response.status_code not in _RETRY_STATUS or attempt == attempts - 1:
                raise
            await asyncio.sleep(_retry_delay(exc.response, attempt))
        except (httpx.TransportError, httpx.TimeoutException) as exc:
            last = exc
            if attempt == attempts - 1:
                raise
            await asyncio.sleep(_backoff(attempt))

    raise last or RuntimeError(f"GET {url} failed")


def _retry_delay(response: httpx.Response, attempt: int) -> float:
    header = response.headers.get("Retry-After")
    if header:
        try:
            return min(float(header), 30.0)
        except ValueError:
            pass
    return _backoff(attempt)


def _backoff(attempt: int) -> float:
    return min(2.0**attempt, 8.0) + random.uniform(0, 0.5)
