"""Create or update the Airtable base this app runs on.

Run once before first use, and again after any change to `airtable_schema.py`:

    python setup_airtable.py                 # create/patch tables in AIRTABLE_BASE_ID
    python setup_airtable.py --create-base   # make a new base first (needs a workspace id)
    python setup_airtable.py --dry-run       # show what would change, touch nothing

It is safe to re-run. Existing tables are left alone and only genuinely missing
fields are added, so running it after a schema change is a migration rather than
a reset. It never deletes a table or a field — Airtable's metadata API cannot
undo that, and a script that can silently drop a column holding paid customers'
data has no business existing.
"""
from __future__ import annotations

import argparse
import asyncio
import sys

from app import airtable
from app.airtable_schema import TABLES
from app.config import get_settings

settings = get_settings()


async def existing_tables() -> dict[str, dict]:
    body = await airtable.request("GET", f"{airtable.META_ROOT}/bases/{airtable.base_id()}/tables")
    return {t["name"]: t for t in body.get("tables", [])}


async def create_base(workspace_id: str) -> str:
    """Create a new base with the full schema in one call, and return its id."""
    body = await airtable.request(
        "POST",
        f"{airtable.META_ROOT}/bases",
        json={
            "name": "Lacuna",
            "workspaceId": workspace_id,
            # Airtable requires at least one table at creation; the rest are
            # added by the normal sync path below.
            "tables": [TABLES[0]],
        },
    )
    return body["id"]


async def sync(dry_run: bool = False) -> None:
    base = airtable.base_id()
    print(f"Base {base}\n")
    present = await existing_tables()

    for spec in TABLES:
        name = spec["name"]
        table = present.get(name)

        if table is None:
            print(f"  + table {name} ({len(spec['fields'])} fields)")
            if not dry_run:
                await airtable.request(
                    "POST",
                    f"{airtable.META_ROOT}/bases/{base}/tables",
                    json=spec,
                )
            continue

        have = {f["name"] for f in table.get("fields", [])}
        missing = [f for f in spec["fields"] if f["name"] not in have]
        if not missing:
            print(f"  = table {name} up to date")
            continue

        print(f"  ~ table {name}: adding {', '.join(f['name'] for f in missing)}")
        if dry_run:
            continue
        for field in missing:
            await airtable.request(
                "POST",
                f"{airtable.META_ROOT}/bases/{base}/tables/{table['id']}/fields",
                json=field,
            )

    extra = set(present) - {t["name"] for t in TABLES}
    if extra:
        print(f"\n  note: base also contains {', '.join(sorted(extra))} — left untouched.")

    print("\nDone." if not dry_run else "\nDry run — nothing was changed.")


async def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--create-base", action="store_true",
                        help="create a new base in AIRTABLE_WORKSPACE_ID first")
    parser.add_argument("--dry-run", action="store_true",
                        help="report what would change without changing it")
    args = parser.parse_args()

    if not settings.airtable_api_key:
        print("AIRTABLE_API_KEY is not set. Copy .env.example to .env and fill it in.",
              file=sys.stderr)
        return 1

    try:
        if args.create_base:
            if not settings.airtable_workspace_id:
                print("--create-base needs AIRTABLE_WORKSPACE_ID (the wsp... id from "
                      "your Airtable URL).", file=sys.stderr)
                return 1
            base_id = await create_base(settings.airtable_workspace_id)
            print(f"Created base {base_id}\n")
            print(f"Add this to backend/.env:\n\n    AIRTABLE_BASE_ID={base_id}\n")
            print("Then re-run `python setup_airtable.py` to finish the schema.")
            return 0

        if not settings.airtable_base_id:
            print("AIRTABLE_BASE_ID is not set. Either set it, or run with "
                  "--create-base to make one.", file=sys.stderr)
            return 1

        await sync(dry_run=args.dry_run)
        return 0
    finally:
        await airtable.close_client()


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
