"""The datastore, expressed in the language of the application.

This replaces what SQLAlchemy models and sessions used to do. Records come back
as plain dicts with an ``id`` (an Airtable record id such as ``recAbC123``) and
whatever fields the record carries, normalised so callers never have to reason
about Airtable's quirks:

  * Airtable omits empty fields from a response entirely, so a user who has
    never had credits has no ``credits`` key at all. Every read goes through a
    normaliser that fills the defaults the old column definitions used to.

  * Airtable has no JSON type. `topics` and `payload` are stored as JSON text
    and parsed back here, so the rest of the app sees lists and dicts.

  * Ids are strings now, not integers. Anything that used to do arithmetic or
    ordering on a primary key has to sort on ``created_at`` instead.

One honest limitation worth stating: Airtable offers no transactions and no
atomic increment. A credit balance is read, adjusted and written back, so two
requests racing on the same account can lose one of the two updates.

`balance_lock()` below serialises those read-modify-write cycles per account,
which closes the race for a single API process — the deployment this runs in
today. It does **not** close it across processes: two workers behind a load
balancer still race, because the lock lives in memory. Anything spending real
money at that scale needs the balance in a store with atomic increments, with
Airtable kept for the corpus. That is a migration, not a patch, and it is
written down here so nobody discovers it by losing a customer's credits.
"""
from __future__ import annotations

import asyncio
import json
from datetime import UTC, datetime
from typing import Any

from . import airtable
from .airtable_schema import ARTIFACTS, LEDGER, ORGS, PAPERS, PROJECTS, USERS


def now_iso() -> str:
    return datetime.now(UTC).isoformat()


def _json_loads(raw: Any, fallback: Any) -> Any:
    if raw in (None, ""):
        return fallback
    if isinstance(raw, (list, dict)):
        return raw
    try:
        return json.loads(raw)
    except (TypeError, ValueError):
        return fallback


# ---------------------------------------------------------------------------
# Normalisers — one per table, filling the defaults the schema used to supply.
# ---------------------------------------------------------------------------

def _user(rec: dict | None) -> dict | None:
    if rec is None:
        return None
    return {
        "id": rec["id"],
        "email": rec.get("email", ""),
        "password_hash": rec.get("password_hash", ""),
        "name": rec.get("name", ""),
        "plan": rec.get("plan", "free"),
        "credits": int(rec.get("credits") or 0),
        "org_id": rec.get("org_id", ""),
        "org_role": rec.get("org_role", ""),
        "created_at": rec.get("created_at", ""),
    }


def _org(rec: dict | None) -> dict | None:
    if rec is None:
        return None
    return {
        "id": rec["id"],
        "name": rec.get("name", ""),
        "owner_user_id": rec.get("owner_user_id", ""),
        "plan": rec.get("plan", "lab"),
        "credits": int(rec.get("credits") or 0),
        "seats": int(rec.get("seats") or 1),
        "created_at": rec.get("created_at", ""),
    }


def _ledger(rec: dict) -> dict:
    return {
        "id": rec["id"],
        "user_id": rec.get("user_id", ""),
        "org_id": rec.get("org_id", ""),
        "delta": int(rec.get("delta") or 0),
        "balance_after": int(rec.get("balance_after") or 0),
        "reason": rec.get("reason", ""),
        "detail": rec.get("detail", ""),
        "input_tokens": int(rec.get("input_tokens") or 0),
        "output_tokens": int(rec.get("output_tokens") or 0),
        "usd_cost": float(rec.get("usd_cost") or 0.0),
        "model": rec.get("model", ""),
        "created_at": rec.get("created_at", ""),
    }


def _project(rec: dict | None) -> dict | None:
    if rec is None:
        return None
    return {
        "id": rec["id"],
        "user_id": rec.get("user_id", ""),
        "title": rec.get("title", ""),
        "question": rec.get("question", ""),
        "created_at": rec.get("created_at", ""),
    }


def _paper(rec: dict) -> dict:
    return {
        "id": rec["id"],
        "project_id": rec.get("project_id", ""),
        "external_id": rec.get("external_id", ""),
        "doi": rec.get("doi", ""),
        "title": rec.get("title", ""),
        "authors": rec.get("authors", ""),
        "year": int(rec.get("year") or 0),
        "source": rec.get("source", ""),
        "url": rec.get("url", ""),
        "abstract": rec.get("abstract", ""),
        "topics": _json_loads(rec.get("topics"), []),
        "venue": rec.get("venue", ""),
        "citation_count": int(rec.get("citation_count") or 0),
        "is_retracted": bool(rec.get("is_retracted")),
        "is_open_access": bool(rec.get("is_open_access")),
        "pmcid": rec.get("pmcid", ""),
        "also_in": _json_loads(rec.get("also_in"), []),
        "full_text": rec.get("full_text", ""),
        "sections": _json_loads(rec.get("sections"), {}),
        "fulltext_source": rec.get("fulltext_source", "none"),
        "created_at": rec.get("created_at", ""),
    }


def _artifact(rec: dict) -> dict:
    return {
        "id": rec["id"],
        "project_id": rec.get("project_id", ""),
        "kind": rec.get("kind", ""),
        "payload": _json_loads(rec.get("payload"), {}),
        "created_at": rec.get("created_at", ""),
    }


_OLDEST_FIRST = [("created_at", "asc")]
_NEWEST_FIRST = [("created_at", "desc")]


def _owned_by(field: str, record_id: str) -> str:
    return f"{{{field}}} = {airtable.quote_value(record_id)}"


# ---------------------------------------------------------------------------
# Users
# ---------------------------------------------------------------------------

async def create_user(
    *, email: str, password_hash: str, name: str = "", plan: str = "free", credits: int = 0
) -> dict:
    rec = await airtable.create(USERS, {
        "email": email,
        "password_hash": password_hash,
        "name": name,
        "plan": plan,
        "credits": credits,
        "created_at": now_iso(),
    })
    return _user(rec)


async def get_user(user_id: str) -> dict | None:
    return _user(await airtable.get(USERS, user_id))


async def get_user_by_email(email: str) -> dict | None:
    # Airtable's LOWER() keeps the lookup case-insensitive, matching how the
    # unique index on the old users.email column behaved in practice.
    formula = f"LOWER({{email}}) = {airtable.quote_value(email.strip().lower())}"
    return _user(await airtable.first(USERS, formula=formula))


async def update_user(user_id: str, **fields) -> dict:
    return _user(await airtable.update(USERS, user_id, fields))


# ---------------------------------------------------------------------------
# Orgs — the Lab plan's shared credit pool
# ---------------------------------------------------------------------------
# The previous build sold a $99 "shared allowance for a team" against a schema
# with no team in it: one User owned everything, and there was no way to add a
# seat or share a project. The plan could not be delivered as described.

async def create_org(*, name: str, owner_user_id: str, plan: str = "lab",
                     credits: int = 0, seats: int = 5) -> dict:
    rec = await airtable.create(ORGS, {
        "name": name,
        "owner_user_id": owner_user_id,
        "plan": plan,
        "credits": credits,
        "seats": seats,
        "created_at": now_iso(),
    })
    return _org(rec)


async def get_org(org_id: str) -> dict | None:
    return _org(await airtable.get(ORGS, org_id))


async def update_org(org_id: str, **fields) -> dict:
    return _org(await airtable.update(ORGS, org_id, fields))


async def list_org_members(org_id: str) -> list[dict]:
    rows = await airtable.select(USERS, formula=_owned_by("org_id", org_id))
    return [_user(r) for r in rows]


# ---------------------------------------------------------------------------
# Balance serialisation
# ---------------------------------------------------------------------------
# Airtable cannot do `UPDATE users SET credits = credits - 5`. Every charge is a
# read, a subtraction and a write, and two of those interleaving loses one.
# These locks make the cycle atomic within this process. See the module
# docstring for what they do not cover.

_balance_locks: dict[str, asyncio.Lock] = {}


def balance_lock(account_id: str) -> asyncio.Lock:
    """The lock guarding one account's credit balance.

    Keyed by org id for Lab members and user id otherwise, so seats sharing a
    pool contend on the pool rather than on themselves.
    """
    lock = _balance_locks.get(account_id)
    if lock is None:
        lock = _balance_locks[account_id] = asyncio.Lock()
    return lock


async def account_for(user: dict) -> tuple[str, dict, str]:
    """Which balance this user spends from.

    Returns (kind, record, account_id) where kind is "org" or "user". A Lab seat
    draws on the org pool; everyone else draws on their own balance.
    """
    org_id = user.get("org_id") or ""
    if org_id:
        org = await get_org(org_id)
        if org:
            return "org", org, org["id"]
    return "user", user, user["id"]


# ---------------------------------------------------------------------------
# Ledger
# ---------------------------------------------------------------------------

async def add_ledger_entry(
    *, user_id: str, delta: int, balance_after: int, reason: str, detail: str = "",
    org_id: str = "", input_tokens: int = 0, output_tokens: int = 0,
    usd_cost: float = 0.0, model: str = "",
) -> dict:
    rec = await airtable.create(LEDGER, {
        "user_id": user_id,
        "org_id": org_id,
        "delta": delta,
        "balance_after": balance_after,
        "reason": reason,
        "detail": detail,
        "input_tokens": input_tokens,
        "output_tokens": output_tokens,
        "usd_cost": round(usd_cost, 6),
        "model": model,
        "created_at": now_iso(),
    })
    return _ledger(rec)


async def list_ledger(user_id: str, limit: int = 50) -> list[dict]:
    rows = await airtable.select(
        LEDGER, formula=_owned_by("user_id", user_id), sort=_NEWEST_FIRST, max_records=limit
    )
    return [_ledger(r) for r in rows]


# ---------------------------------------------------------------------------
# Projects
# ---------------------------------------------------------------------------

async def create_project(*, user_id: str, title: str, question: str = "") -> dict:
    rec = await airtable.create(PROJECTS, {
        "user_id": user_id,
        "title": title,
        "question": question,
        "created_at": now_iso(),
    })
    return _project(rec)


async def get_project(project_id: str) -> dict | None:
    return _project(await airtable.get(PROJECTS, project_id))


async def list_projects(user_id: str) -> list[dict]:
    rows = await airtable.select(
        PROJECTS, formula=_owned_by("user_id", user_id), sort=_NEWEST_FIRST
    )
    return [_project(r) for r in rows]


# ---------------------------------------------------------------------------
# Papers
# ---------------------------------------------------------------------------

async def add_papers(project_id: str, papers: list[dict]) -> list[dict]:
    stamp = now_iso()
    rows = [{
        "project_id": project_id,
        "external_id": str(p.get("external_id", "")),
        "doi": str(p.get("doi", "")),
        "title": str(p.get("title", "")),
        "authors": str(p.get("authors", "")),
        "year": int(p.get("year") or 0),
        "source": str(p.get("source", "")),
        "url": str(p.get("url", "")),
        "abstract": str(p.get("abstract", "")),
        "topics": json.dumps(p.get("topics", [])),
        "venue": str(p.get("venue", "")),
        "citation_count": int(p.get("citation_count") or 0),
        "is_retracted": bool(p.get("is_retracted")),
        "is_open_access": bool(p.get("is_open_access")),
        "pmcid": str(p.get("pmcid", "")),
        "also_in": json.dumps(p.get("also_in", [])),
        "full_text": str(p.get("full_text", "")),
        "sections": json.dumps(p.get("sections", {})),
        "fulltext_source": str(p.get("fulltext_source", "none")),
        "created_at": stamp,
    } for p in papers]
    created = await airtable.create_many(PAPERS, rows)
    return [_paper(r) for r in created]


async def list_papers(project_id: str) -> list[dict]:
    rows = await airtable.select(
        PAPERS, formula=_owned_by("project_id", project_id), sort=_OLDEST_FIRST
    )
    return [_paper(r) for r in rows]


async def existing_paper_keys(project_id: str) -> set[str]:
    """DOIs and external ids already in this project.

    Ingesting the same paper twice puts two points where one belongs, which
    inflates local density and can manufacture a void beside it. The corpus has
    to stay a set of distinct works for the map to mean anything.
    """
    rows = await airtable.select(
        PAPERS,
        formula=_owned_by("project_id", project_id),
        fields=["doi", "external_id", "title"],
    )
    keys: set[str] = set()
    for row in rows:
        for value in (row.get("doi"), row.get("external_id")):
            if value:
                keys.add(str(value).strip().lower())
    return keys


# ---------------------------------------------------------------------------
# Artifacts
# ---------------------------------------------------------------------------

async def add_artifact(project_id: str, kind: str, payload: dict) -> dict:
    rec = await airtable.create(ARTIFACTS, {
        "project_id": project_id,
        "kind": kind,
        "payload": json.dumps(payload),
        "created_at": now_iso(),
    })
    return _artifact(rec)


async def list_artifacts(project_id: str) -> list[dict]:
    """Oldest first, so "the last of each kind wins" still means the newest."""
    rows = await airtable.select(
        ARTIFACTS, formula=_owned_by("project_id", project_id), sort=_OLDEST_FIRST
    )
    return [_artifact(r) for r in rows]


async def latest_artifact(project_id: str, kind: str) -> dict | None:
    formula = (
        f"AND({{project_id}} = {airtable.quote_value(project_id)}, "
        f"{{kind}} = {airtable.quote_value(kind)})"
    )
    rec = await airtable.first(ARTIFACTS, formula=formula, sort=_NEWEST_FIRST)
    return _artifact(rec) if rec else None
