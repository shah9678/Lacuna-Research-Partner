from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException

from .. import metering, store
from ..auth import get_current_user
from ..config import ACTIONS, PLANS, TOPUPS, USD_PER_CREDIT, get_settings
from ..providers.llm import active_model
from ..schemas import LedgerOut, OrgIn, OrgInviteIn, PlanIn, TopupIn, UserOut

router = APIRouter(prefix="/billing", tags=["billing"])
settings = get_settings()


@router.get("/pricing")
def pricing():
    """Public pricing, quoted the way it is actually charged.

    Metered actions are shown as a base plus a variable component rather than a
    single number, because a single number would be a lie: the token cost of
    interpreting a 200-paper corpus is not the token cost of interpreting five.
    """
    return {
        "actions": [
            {
                "key": key,
                "label": spec["label"],
                "base_credits": spec.get("flat", 0),
                "per_unit_credits": spec.get("per_unit", 0.0),
                "unit": spec.get("unit"),
                "metered": bool(spec.get("metered")),
                "free": bool(spec.get("free")),
                "blurb": spec.get("blurb", ""),
            }
            for key, spec in ACTIONS.items()
        ],
        "plans": [{"key": k, **v} for k, v in PLANS.items()],
        "topups": TOPUPS,
        "credit_value_usd": USD_PER_CREDIT,
        "metering": {
            "explanation": (
                "Steps that call a language model are billed on the tokens they "
                "actually use, at a fixed markup over provider cost. Search, "
                "ingestion and the gap map are fixed-price computation, and the "
                "power analysis is free."
            ),
            "model": active_model(),
        },
        "examples": _examples(),
    }


def _examples() -> list[dict]:
    """Worked costs for corpora of realistic size, not a five-paper demo."""
    out = []
    for n in (20, 60, 150):
        search = metering.base_cost("literature_search")
        ingest = metering.base_cost("paper_ingest", n) + metering.base_cost("fulltext_fetch", n)
        gap = metering.base_cost("gap_map", n)
        out.append({
            "label": f"Map a {n}-paper corpus",
            "detail": "search, ingest with full text, and compute the gap map",
            "credits": search + ingest + gap,
            "note": "Interpretation and drafting are metered on top of this.",
        })
    out.append({
        "label": "Power analysis",
        "detail": "any number of runs, any design",
        "credits": 0,
        "note": "Free, permanently.",
    })
    return out


@router.post("/estimate")
async def estimate(action: str, units: int = 1, user: dict = Depends(get_current_user)):
    """What an action would cost right now, before committing to it."""
    if action not in ACTIONS:
        raise HTTPException(400, f"Unknown action '{action}'")
    quote = metering.quote(action, units)
    return {**quote, "balance": await metering.current_balance(user)}


@router.get("/ledger", response_model=list[LedgerOut])
async def ledger(user: dict = Depends(get_current_user)):
    return await store.list_ledger(user["id"], limit=100)


@router.post("/topup", response_model=UserOut)
async def topup(body: TopupIn, user: dict = Depends(get_current_user)):
    """Mock top-up.

    Wire a real payment processor here before taking money. The credits are
    granted first and the ledger entry records the intent, so switching to
    Stripe means adding a charge before this line, not restructuring around it.
    """
    bundle = next((t for t in TOPUPS if t["credits"] == body.credits), None)
    if not bundle:
        raise HTTPException(400, "Unknown top-up bundle.")
    if settings.is_production:
        raise HTTPException(501, (
            "Payments are not wired up. This endpoint grants credits without "
            "charging and is disabled outside development."
        ))
    await metering.grant(
        user, bundle["credits"], "topup", f"${bundle['price_usd']} bundle")
    fresh = await store.get_user(user["id"])
    return {**fresh, "credits": await metering.current_balance(fresh)}


@router.post("/plan", response_model=UserOut)
async def change_plan(body: PlanIn, user: dict = Depends(get_current_user)):
    plan = PLANS.get(body.plan)
    if not plan:
        raise HTTPException(400, "Unknown plan.")
    if settings.is_production and plan["price_usd"] > 0:
        raise HTTPException(501, "Paid plans require a payment processor.")

    await store.update_user(user["id"], plan=body.plan)
    fresh = await store.get_user(user["id"])

    # The Lab plan is a shared pool, so it needs an org to hold it. Creating one
    # here is what makes the plan deliverable rather than merely advertised.
    if body.plan == "lab" and not fresh.get("org_id"):
        org = await store.create_org(
            name=f"{fresh.get('name') or fresh['email']}'s lab",
            owner_user_id=fresh["id"], plan="lab", credits=0, seats=plan["seats"])
        await store.update_user(fresh["id"], org_id=org["id"], org_role="owner")
        fresh = await store.get_user(fresh["id"])
        await metering.grant(
            fresh, plan["monthly_credits"], "plan", f"{plan['name']} monthly credits",
            to_org=True)
    else:
        await metering.grant(
            fresh, plan["monthly_credits"], "plan", f"{plan['name']} monthly credits")

    fresh = await store.get_user(fresh["id"])
    return {**fresh, "credits": await metering.current_balance(fresh)}


# ---------------------------------------------------------------------------
# Orgs
# ---------------------------------------------------------------------------
@router.get("/org")
async def get_org(user: dict = Depends(get_current_user)):
    if not user.get("org_id"):
        return {"org": None}
    org = await store.get_org(user["org_id"])
    members = await store.list_org_members(user["org_id"])
    return {
        "org": org,
        "members": [
            {"id": m["id"], "email": m["email"], "name": m["name"],
             "role": m.get("org_role", "member")}
            for m in members
        ],
        "seats_used": len(members),
        "seats_total": (org or {}).get("seats", 0),
    }


@router.post("/org")
async def create_org(body: OrgIn, user: dict = Depends(get_current_user)):
    if user.get("org_id"):
        raise HTTPException(400, "You already belong to a lab.")
    if user.get("plan") != "lab":
        raise HTTPException(402, "Creating a lab requires the Lab plan.")
    org = await store.create_org(
        name=body.name, owner_user_id=user["id"], seats=PLANS["lab"]["seats"])
    await store.update_user(user["id"], org_id=org["id"], org_role="owner")
    return {"org": org}


@router.post("/org/members")
async def add_member(body: OrgInviteIn, user: dict = Depends(get_current_user)):
    """Add an existing account to the lab's shared pool.

    Deliberately not an email invitation flow: sending mail needs a provider and
    a deliverability story, and adding a colleague who already has an account
    covers the case a lab actually has on day one.
    """
    if user.get("org_role") != "owner":
        raise HTTPException(403, "Only the lab owner can add members.")
    org = await store.get_org(user["org_id"])
    if not org:
        raise HTTPException(404, "Lab not found.")

    members = await store.list_org_members(org["id"])
    if len(members) >= org["seats"]:
        raise HTTPException(402, (
            f"The Lab plan includes {org['seats']} seats and all of them are in use."
        ))

    invitee = await store.get_user_by_email(str(body.email))
    if not invitee:
        raise HTTPException(404, (
            "No account with that email. Ask them to sign up first, then add them."
        ))
    if invitee.get("org_id"):
        raise HTTPException(400, "That person already belongs to a lab.")

    await store.update_user(invitee["id"], org_id=org["id"], org_role="member")
    return {"added": invitee["email"], "seats_used": len(members) + 1,
            "seats_total": org["seats"]}


@router.delete("/org/members/{member_id}")
async def remove_member(member_id: str, user: dict = Depends(get_current_user)):
    if user.get("org_role") != "owner":
        raise HTTPException(403, "Only the lab owner can remove members.")
    if member_id == user["id"]:
        raise HTTPException(400, "The owner cannot leave their own lab.")
    member = await store.get_user(member_id)
    if not member or member.get("org_id") != user.get("org_id"):
        raise HTTPException(404, "Not a member of this lab.")
    await store.update_user(member_id, org_id="", org_role="")
    return {"removed": member["email"]}
