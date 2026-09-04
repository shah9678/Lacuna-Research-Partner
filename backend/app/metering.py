"""Credit accounting. The one place credits move.

Three rules, each of them a correction to how the previous build billed.

**Charge after the work, never before.** The old flow debited the account and
then called the provider. When the provider failed, the exception handler
silently substituted canned template text — so a user paid full price for
boilerplate and was never told anything had gone wrong. Here the pre-flight
check only *verifies affordability*; the debit happens once real work exists.

**Meter what was actually consumed.** Flat per-action pricing was calibrated to
a corpus of five abstracts. At a hundred full-text papers the same flat fee lost
money on every call. Token cost is now passed through at a fixed markup, so the
margin is a property of the arithmetic rather than a hope about corpus size.

**Record enough to audit the charge.** Every metered entry stores the token
counts, the model and the dollar cost behind it. A user who thinks a charge was
wrong can be shown exactly where it came from, and we can see which step is
eating the margin.
"""
from __future__ import annotations

import logging
import math
from dataclasses import dataclass, field

from fastapi import HTTPException, status

from . import store
from .config import (
    ACTIONS,
    MARGIN_MULTIPLE,
    USD_PER_CREDIT,
    get_settings,
    model_pricing,
)

log = logging.getLogger(__name__)
settings = get_settings()

# Rough characters-per-token for pre-flight estimates only. Never used to bill —
# the actual charge always comes from the provider's reported usage.
_CHARS_PER_TOKEN = 3.7


class InsufficientCredits(HTTPException):
    def __init__(self, needed: int, have: int, action: str):
        super().__init__(
            status_code=status.HTTP_402_PAYMENT_REQUIRED,
            detail=(
                f"'{ACTIONS[action]['label']}' needs about {needed} credits and the "
                f"balance is {have}. Top up to continue."
            ),
        )


class UnknownAction(HTTPException):
    def __init__(self, action: str):
        super().__init__(400, f"Unknown action '{action}'")


@dataclass
class Usage:
    """What one provider call consumed. Comes from the API response, not a guess.

    `usd_override` exists for costs that are not chat tokens — embedding spend,
    priced per input token with no output side. Keeping it on the same object
    means one charge path handles both, and the ledger records a single dollar
    figure per action however that action spent money.
    """

    input_tokens: int = 0
    output_tokens: int = 0
    model: str = ""
    calls: int = 0
    usd_override: float | None = None

    def add(self, other: Usage) -> Usage:
        overrides = [u for u in (self.usd_override, other.usd_override) if u is not None]
        return Usage(
            input_tokens=self.input_tokens + other.input_tokens,
            output_tokens=self.output_tokens + other.output_tokens,
            model=other.model or self.model,
            calls=self.calls + other.calls,
            usd_override=sum(overrides) if overrides else None,
        )

    @property
    def total_tokens(self) -> int:
        return self.input_tokens + self.output_tokens

    def usd(self) -> float:
        if self.usd_override is not None:
            return self.usd_override
        if not self.model:
            return 0.0
        # One rate for every model while the product is in testing, so an
        # action's credit cost does not depend on which vendor answered.
        price = model_pricing(self.model)
        return (
            self.input_tokens * price["input"] / 1_000_000
            + self.output_tokens * price["output"] / 1_000_000
        )


@dataclass
class Charge:
    """The outcome of settling one action."""

    action: str
    credits: int
    balance_after: int
    usage: Usage = field(default_factory=Usage)
    usd_cost: float = 0.0
    breakdown: dict = field(default_factory=dict)


def estimate_tokens(text: str) -> int:
    return max(1, int(len(text) / _CHARS_PER_TOKEN))


def _spec(action: str) -> dict:
    spec = ACTIONS.get(action)
    if spec is None:
        raise UnknownAction(action)
    return spec


def credits_for_usd(usd: float) -> int:
    """Dollars of provider cost → credits, at the configured markup."""
    if usd <= 0:
        return 0
    return math.ceil(usd * MARGIN_MULTIPLE / USD_PER_CREDIT)


def base_cost(action: str, units: int = 1) -> int:
    """The non-metered part: flat fee plus per-unit, rounded up once at the end."""
    spec = _spec(action)
    if spec.get("free"):
        return 0
    return math.ceil(spec.get("flat", 0) + spec.get("per_unit", 0.0) * max(units, 0))


def quote(action: str, units: int = 1, estimated_input_chars: int = 0,
          estimated_output_tokens: int = 1200) -> dict:
    """What this action will cost, before running it.

    Metered actions can only be estimated — the true figure needs the response.
    The estimate is deliberately generous so the pre-flight check errs toward
    refusing a call the user cannot afford rather than overdrawing them.
    """
    spec = _spec(action)
    total = base_cost(action, units)
    metered_credits = 0
    if spec.get("metered") and settings.llm_provider == "anthropic":
        projected = Usage(
            input_tokens=estimated_input_chars and estimate_tokens("x" * estimated_input_chars),
            output_tokens=estimated_output_tokens,
            model=settings.anthropic_model,
        )
        metered_credits = credits_for_usd(projected.usd())
        total += metered_credits
    return {
        "action": action,
        "label": spec["label"],
        "base_credits": base_cost(action, units),
        "estimated_metered_credits": metered_credits,
        "estimated_credits": total,
        "metered": bool(spec.get("metered")),
        "free": bool(spec.get("free")),
        "units": units,
    }


async def ensure_affordable(user: dict, action: str, units: int = 1,
                            estimated_input_chars: int = 0) -> dict:
    """Pre-flight check. Verifies the balance covers the estimate; charges nothing.

    Deliberately separate from `settle`. Nothing is debited until work exists.
    """
    estimate = quote(action, units, estimated_input_chars)
    if estimate["estimated_credits"] <= 0:
        return estimate
    _kind, record, _account_id = await store.account_for(user)
    balance = int(record.get("credits") or 0)
    if balance < estimate["estimated_credits"]:
        raise InsufficientCredits(estimate["estimated_credits"], balance, action)
    return estimate


async def settle(user: dict, action: str, units: int = 1,
                 usage: Usage | None = None, detail: str = "") -> Charge:
    """Debit for work that has already succeeded, and record how it was priced.

    Runs under the account's balance lock so the read-modify-write cycle cannot
    interleave with another charge on the same account within this process.
    """
    spec = _spec(action)
    usage = usage or Usage()
    usd = usage.usd()
    credits = base_cost(action, units)
    metered_credits = credits_for_usd(usd) if spec.get("metered") else 0
    credits += metered_credits

    kind, record, account_id = await store.account_for(user)
    async with store.balance_lock(account_id):
        # Re-read inside the lock: the balance may have moved since the
        # pre-flight check, which was deliberately not a reservation.
        fresh = (await store.get_org(account_id)) if kind == "org" else (
            await store.get_user(account_id))
        record = fresh or record
        balance = int(record.get("credits") or 0)

        if credits > balance:
            # The work is already done and cannot be un-done, so refusing here
            # would mean giving it away *and* logging an error. Take the balance
            # to zero, record the true cost, and let the next pre-flight refuse.
            credits = balance

        new_balance = balance - credits
        if kind == "org":
            await store.update_org(account_id, credits=new_balance)
        else:
            await store.update_user(account_id, credits=new_balance)

        await store.add_ledger_entry(
            user_id=user["id"],
            org_id=account_id if kind == "org" else "",
            delta=-credits,
            balance_after=new_balance,
            reason=action,
            detail=detail or f"x{units}",
            input_tokens=usage.input_tokens,
            output_tokens=usage.output_tokens,
            usd_cost=usd,
            model=usage.model,
        )

    return Charge(
        action=action,
        credits=credits,
        balance_after=new_balance,
        usage=usage,
        usd_cost=usd,
        breakdown={
            "base": base_cost(action, units),
            "metered": metered_credits,
            "units": units,
            "input_tokens": usage.input_tokens,
            "output_tokens": usage.output_tokens,
            "model": usage.model,
        },
    )


async def grant(user: dict, credits: int, reason: str, detail: str = "",
                to_org: bool = False) -> int:
    """Add credits. Returns the new balance."""
    kind, _record, account_id = await store.account_for(user)
    if not to_org:
        kind, account_id = "user", user["id"]

    async with store.balance_lock(account_id):
        fresh = (await store.get_org(account_id)) if kind == "org" else (
            await store.get_user(account_id))
        balance = int((fresh or {}).get("credits") or 0)
        new_balance = balance + credits
        if kind == "org":
            await store.update_org(account_id, credits=new_balance)
        else:
            await store.update_user(account_id, credits=new_balance)
        await store.add_ledger_entry(
            user_id=user["id"],
            org_id=account_id if kind == "org" else "",
            delta=credits,
            balance_after=new_balance,
            reason=reason,
            detail=detail,
        )
    return new_balance


async def current_balance(user: dict) -> int:
    _kind, record, _account_id = await store.account_for(user)
    return int(record.get("credits") or 0)
