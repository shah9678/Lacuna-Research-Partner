from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ..auth import get_current_user
from ..billing import grant
from ..config import ACTION_COSTS, ACTION_LABELS, PLANS, TOPUPS
from ..database import get_db
from ..models import LedgerEntry, User
from ..schemas import LedgerOut, PlanIn, TopupIn, UserOut

router = APIRouter(prefix="/billing", tags=["billing"])


@router.get("/pricing")
def pricing():
    """Public pricing so the UI can quote real costs before a user acts."""
    return {
        "actions": [
            {"key": k, "label": ACTION_LABELS[k], "credits": v}
            for k, v in ACTION_COSTS.items()
        ],
        "plans": [{"key": k, **v} for k, v in PLANS.items()],
        "topups": TOPUPS,
        "examples": [
            {"label": "Ingest 5 papers", "credits": ACTION_COSTS["paper_ingest"] * 5},
            {"label": "Ingest 5 papers + map gaps",
             "credits": ACTION_COSTS["paper_ingest"] * 5 + ACTION_COSTS["gap_analysis"]},
            {"label": "Full loop on 5 papers",
             "credits": ACTION_COSTS["paper_ingest"] * 5
             + ACTION_COSTS["gap_analysis"] + ACTION_COSTS["hypothesis_gen"]
             + ACTION_COSTS["experiment_design"] + ACTION_COSTS["simulation_run"]
             + ACTION_COSTS["explain_findings"]},
        ],
    }


@router.get("/ledger", response_model=list[LedgerOut])
def ledger(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return (
        db.query(LedgerEntry)
        .filter(LedgerEntry.user_id == user.id)
        .order_by(LedgerEntry.id.desc())
        .limit(50)
        .all()
    )


@router.post("/topup", response_model=UserOut)
def topup(body: TopupIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Mock top-up. Wire a real payment processor (Stripe) here in production."""
    bundle = next((t for t in TOPUPS if t["credits"] == body.credits), None)
    if not bundle:
        raise HTTPException(400, "Unknown top-up bundle.")
    grant(db, user, bundle["credits"], "topup", f"${bundle['price_usd']} bundle")
    db.refresh(user)
    return user


@router.post("/plan", response_model=UserOut)
def change_plan(body: PlanIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    plan = PLANS.get(body.plan)
    if not plan:
        raise HTTPException(400, "Unknown plan.")
    user.plan = body.plan
    db.commit()
    grant(db, user, plan["monthly_credits"], "plan", f"{plan['name']} monthly credits")
    db.refresh(user)
    return user
