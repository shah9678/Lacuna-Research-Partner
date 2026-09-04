"""Create a demo account.

    python seed.py                 # demo@lacuna.ai, generated password
    python seed.py --password ...  # choose one

The password is generated rather than hardcoded. The previous version shipped
`demo@lacuna.ai / research`, which is a working login on every deployment that
ever ran the seed — including any that reached the public internet.
"""
from __future__ import annotations

import argparse
import asyncio
import secrets
import sys

from app import airtable, metering, store
from app.auth import hash_password

EMAIL = "demo@lacuna.ai"


async def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--email", default=EMAIL)
    parser.add_argument("--password", default=None)
    parser.add_argument("--credits", type=int, default=3_000)
    args = parser.parse_args()

    if not airtable.is_configured():
        print("Airtable is not configured. Fill in backend/.env and run "
              "`python setup_airtable.py` first.", file=sys.stderr)
        return 1

    try:
        if await store.get_user_by_email(args.email):
            print(f"{args.email} already exists — nothing to do.")
            return 0

        password = args.password or secrets.token_urlsafe(12)
        user = await store.create_user(
            email=args.email,
            password_hash=hash_password(password),
            name="Demo Researcher",
            plan="researcher",
        )
        await metering.grant(user, args.credits, "plan", "Demo credits")

        print(f"Created {args.email}")
        print(f"Password: {password}")
        print(f"Credits:  {args.credits}")
        if not args.password:
            print("\nSave that password — it is not stored anywhere in readable form.")
        return 0
    finally:
        await airtable.close_client()


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
