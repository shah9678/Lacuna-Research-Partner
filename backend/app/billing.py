"""Credit accounting. The one place credits move, so balances stay consistent."""
from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from .config import ACTION_COSTS
from .models import LedgerEntry, User


class InsufficientCredits(HTTPException):
    def __init__(self, needed: int, have: int):
        super().__init__(
            status_code=status.HTTP_402_PAYMENT_REQUIRED,
            detail=f"Needs {needed} credits, balance is {have}. Top up to continue.",
        )


def cost_of(action: str, quantity: int = 1) -> int:
    if action not in ACTION_COSTS:
        raise HTTPException(400, f"Unknown action '{action}'")
    return ACTION_COSTS[action] * max(quantity, 1)


def _record(db: Session, user: User, delta: int, reason: str, detail: str = "") -> None:
    user.credits += delta
    db.add(LedgerEntry(
        user_id=user.id, delta=delta, balance_after=user.credits,
        reason=reason, detail=detail,
    ))


def charge(db: Session, user: User, action: str, quantity: int = 1, detail: str = "") -> int:
    """Debit the user for an action. Raises 402 if they can't afford it."""
    price = cost_of(action, quantity)
    if user.credits < price:
        raise InsufficientCredits(price, user.credits)
    _record(db, user, -price, action, detail or f"x{quantity}")
    db.commit()
    return price


def grant(db: Session, user: User, credits: int, reason: str, detail: str = "") -> None:
    _record(db, user, credits, reason, detail)
    db.commit()
