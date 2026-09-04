"""Airtable transport. Every read and write to the datastore goes through here.

This is deliberately thin: URL building, the rate limit, retries, and error
translation. Anything that knows what a *user* or a *project* is belongs in
`store.py` instead.

Two things this layer has to get right, because Airtable is a remote API rather
than a local file:

  * **Rate limiting.** Airtable allows 5 requests per second per base and answers
    the sixth with a 429 that then locks the base out for 30 seconds. Backing off
    after the fact is far more expensive than not tripping it, so requests are
    paced to stay under the limit.

  * **Transient failure.** A 429 or a 5xx is not a bug in the caller. Those are
    retried with backoff; a 4xx is surfaced immediately because retrying a
    malformed request just wastes the budget.
"""
from __future__ import annotations

import asyncio
import time
from collections.abc import Iterable, Sequence
from typing import Any
from urllib.parse import quote

import httpx
from fastapi import HTTPException

from .config import get_settings

API_ROOT = "https://api.airtable.com/v0"
META_ROOT = f"{API_ROOT}/meta"

# Airtable's ceiling is 5 req/s per base. Sitting just under it leaves headroom
# for clock skew and for requests already in flight when a burst arrives.
_REQUESTS_PER_SECOND = 4.0
_MAX_ATTEMPTS = 4
_TIMEOUT = httpx.Timeout(30.0, connect=10.0)

# Airtable accepts at most 10 records per batch create/update.
BATCH_SIZE = 10


class AirtableError(HTTPException):
    """An Airtable call failed in a way the caller cannot fix by retrying."""

    def __init__(self, status_code: int, message: str):
        # 502 rather than passing Airtable's status through: from the client's
        # point of view our upstream broke, not their request.
        super().__init__(status_code=502, detail=f"Airtable error ({status_code}): {message}")


class AirtableNotConfigured(HTTPException):
    def __init__(self, missing: str):
        super().__init__(
            status_code=503,
            detail=(
                f"Airtable is not configured: {missing} is unset. "
                "See backend/.env.example and run `python setup_airtable.py`."
            ),
        )


class _Throttle:
    """Paces calls to a fixed rate across all concurrent callers."""

    def __init__(self, per_second: float):
        self._interval = 1.0 / per_second
        self._lock = asyncio.Lock()
        self._next_slot = 0.0

    async def acquire(self) -> None:
        async with self._lock:
            now = time.monotonic()
            slot = max(now, self._next_slot)
            self._next_slot = slot + self._interval
        # Sleep outside the lock so waiting callers queue for distinct slots
        # instead of serialising on the lock itself.
        delay = slot - time.monotonic()
        if delay > 0:
            await asyncio.sleep(delay)


_throttle = _Throttle(_REQUESTS_PER_SECOND)
_client: httpx.AsyncClient | None = None
_client_lock = asyncio.Lock()


def _api_key() -> str:
    key = get_settings().airtable_api_key
    if not key:
        raise AirtableNotConfigured("AIRTABLE_API_KEY")
    return key


def base_id() -> str:
    bid = get_settings().airtable_base_id
    if not bid:
        raise AirtableNotConfigured("AIRTABLE_BASE_ID")
    return bid


def is_configured() -> bool:
    s = get_settings()
    return bool(s.airtable_api_key and s.airtable_base_id)


async def get_client() -> httpx.AsyncClient:
    global _client
    if _client is None:
        async with _client_lock:
            if _client is None:
                _client = httpx.AsyncClient(timeout=_TIMEOUT)
    return _client


async def close_client() -> None:
    global _client
    if _client is not None:
        await _client.aclose()
        _client = None


async def request(
    method: str,
    url: str,
    *,
    json: dict | None = None,
    params: Sequence[tuple[str, Any]] | dict | None = None,
) -> dict:
    """One Airtable call, paced and retried. Returns the decoded body."""
    client = await get_client()
    headers = {"Authorization": f"Bearer {_api_key()}"}
    last_error = "no response"

    for attempt in range(_MAX_ATTEMPTS):
        await _throttle.acquire()
        try:
            resp = await client.request(method, url, json=json, params=params, headers=headers)
        except httpx.HTTPError as exc:
            last_error = str(exc)
            if attempt == _MAX_ATTEMPTS - 1:
                raise AirtableError(0, f"could not reach Airtable: {last_error}") from exc
            await asyncio.sleep(0.5 * 2**attempt)
            continue

        if resp.status_code == 429 or resp.status_code >= 500:
            last_error = _message(resp)
            if attempt == _MAX_ATTEMPTS - 1:
                raise AirtableError(resp.status_code, last_error)
            # Airtable's 429 lock-out is 30s; honour Retry-After when it sends one.
            retry_after = resp.headers.get("Retry-After")
            wait = float(retry_after) if retry_after else 0.5 * 2**attempt
            await asyncio.sleep(wait)
            continue

        if resp.status_code >= 400:
            raise AirtableError(resp.status_code, _message(resp))

        return resp.json() if resp.content else {}

    raise AirtableError(0, last_error)


def _message(resp: httpx.Response) -> str:
    try:
        body = resp.json()
    except ValueError:
        return resp.text[:300] or resp.reason_phrase
    err = body.get("error", body)
    if isinstance(err, dict):
        return err.get("message") or err.get("type") or str(err)[:300]
    return str(err)[:300]


# ---------------------------------------------------------------------------
# Record operations
# ---------------------------------------------------------------------------

def table_url(table: str) -> str:
    return f"{API_ROOT}/{base_id()}/{quote(table, safe='')}"


def quote_value(value: str) -> str:
    """Escape a Python string for use inside a filterByFormula expression."""
    return '"' + str(value).replace("\\", "\\\\").replace('"', '\\"') + '"'


def flatten(record: dict) -> dict:
    """Airtable's ``{id, createdTime, fields}`` → a flat dict keyed like a row."""
    return {"id": record["id"], **record.get("fields", {})}


async def create(table: str, fields: dict) -> dict:
    body = await request("POST", table_url(table), json={"fields": _clean(fields), "typecast": True})
    return flatten(body)


async def create_many(table: str, rows: Iterable[dict]) -> list[dict]:
    """Batch create. Airtable caps a batch at 10, so longer runs are chunked."""
    rows = list(rows)
    created: list[dict] = []
    for i in range(0, len(rows), BATCH_SIZE):
        chunk = [{"fields": _clean(r)} for r in rows[i : i + BATCH_SIZE]]
        body = await request("POST", table_url(table), json={"records": chunk, "typecast": True})
        created.extend(flatten(r) for r in body.get("records", []))
    return created


async def update(table: str, record_id: str, fields: dict) -> dict:
    body = await request(
        "PATCH",
        f"{table_url(table)}/{record_id}",
        json={"fields": _clean(fields), "typecast": True},
    )
    return flatten(body)


async def get(table: str, record_id: str) -> dict | None:
    """Fetch one record by id. A missing record is ``None``, not an error."""
    if not record_id or not record_id.startswith("rec"):
        return None
    try:
        body = await request("GET", f"{table_url(table)}/{record_id}")
    except AirtableError as exc:
        if "NOT_FOUND" in exc.detail or "(404)" in exc.detail:
            return None
        raise
    return flatten(body)


async def delete(table: str, record_id: str) -> None:
    await request("DELETE", f"{table_url(table)}/{record_id}")


async def select(
    table: str,
    *,
    formula: str | None = None,
    sort: list[tuple[str, str]] | None = None,
    max_records: int | None = None,
    fields: list[str] | None = None,
) -> list[dict]:
    """List records, following Airtable's pagination to the end."""
    params: list[tuple[str, Any]] = [("pageSize", str(min(max_records or 100, 100)))]
    if formula:
        params.append(("filterByFormula", formula))
    for i, (field, direction) in enumerate(sort or []):
        params.append((f"sort[{i}][field]", field))
        params.append((f"sort[{i}][direction]", direction))
    for f in fields or []:
        params.append(("fields[]", f))
    if max_records:
        params.append(("maxRecords", str(max_records)))

    out: list[dict] = []
    offset: str | None = None
    while True:
        page_params = params + ([("offset", offset)] if offset else [])
        body = await request("GET", table_url(table), params=page_params)
        out.extend(flatten(r) for r in body.get("records", []))
        offset = body.get("offset")
        if not offset or (max_records and len(out) >= max_records):
            break
    return out[:max_records] if max_records else out


async def first(
    table: str, *, formula: str, sort: list[tuple[str, str]] | None = None
) -> dict | None:
    rows = await select(table, formula=formula, sort=sort, max_records=1)
    return rows[0] if rows else None


def _clean(fields: dict) -> dict:
    """Drop ``None`` values — Airtable treats a null as "clear this field"."""
    return {k: v for k, v in fields.items() if v is not None}
