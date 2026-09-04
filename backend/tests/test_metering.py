"""Billing behaviour, with the old bugs written down as tests.

The two defects being locked out here both cost users money:

  1. The account was debited *before* the provider ran, and a provider failure
     was answered with canned text. A failed call charged full price for a
     template and reported success.
  2. Pricing was flat per action, calibrated to a five-abstract corpus, so a
     large corpus was served below cost.
"""
from __future__ import annotations

import asyncio

import pytest

from app import metering
from app.config import ACTIONS, MARGIN_MULTIPLE, USD_PER_CREDIT
from app.metering import Usage


# ---------------------------------------------------------------------------
# Pure pricing arithmetic
# ---------------------------------------------------------------------------
def test_usage_costs_the_flat_rate():
    """One rate, applied to the tokens actually consumed."""
    usage = Usage(input_tokens=1_000_000, output_tokens=1_000_000, model="claude-sonnet-5")
    assert usage.usd() == pytest.approx(12.00)  # $2 in + $10 out

    half = Usage(input_tokens=500_000, output_tokens=500_000, model="claude-sonnet-5")
    assert half.usd() == pytest.approx(6.00)


def test_the_same_action_costs_the_same_whichever_vendor_answers():
    """Billing is model-independent while the product is in testing.

    Pricing per model made an action's credit cost depend on which vendor
    happened to answer, so two users running the identical step could see
    different invoices. It also meant adding a provider was a pricing change.
    """
    tokens = {"input_tokens": 250_000, "output_tokens": 40_000}
    costs = {
        m: Usage(**tokens, model=m).usd()
        for m in ("claude-sonnet-5", "claude-opus-5", "gpt-5", "gpt-5-mini",
                  "some-model-released-after-this-was-written")
    }
    assert len(set(costs.values())) == 1, f"rate varied by model: {costs}"
    assert all(c > 0 for c in costs.values())


def test_usage_without_a_model_costs_nothing():
    """Computed steps report no model and must never accrue a token charge."""
    assert Usage(input_tokens=999, output_tokens=999).usd() == 0.0


def test_markup_delivers_the_intended_margin():
    usd = 1.0
    credits = metering.credits_for_usd(usd)
    revenue = credits * USD_PER_CREDIT
    assert revenue >= usd * MARGIN_MULTIPLE * 0.999
    margin = (revenue - usd) / revenue
    assert margin >= 0.74, f"gross margin fell to {margin:.1%}"


def test_ingestion_is_cheap_enough_to_encourage_big_corpora():
    """The pricing has to reward the behaviour that makes the product good.

    Under the old flat rate, 150 papers cost 300 credits and users stayed small.
    """
    assert metering.base_cost("paper_ingest", 150) <= 30
    assert metering.base_cost("paper_ingest", 5) <= 1


def test_power_analysis_is_free_at_every_size():
    for units in (1, 10, 1000):
        assert metering.base_cost("power_analysis", units) == 0
    assert metering.quote("power_analysis")["estimated_credits"] == 0


def test_per_unit_costs_round_up_once_not_per_unit():
    """Rounding each paper up separately would make 5 papers cost 5, not 1."""
    per_unit = ACTIONS["paper_ingest"]["per_unit"]
    assert per_unit < 1, "this test only means something for a fractional rate"
    assert metering.base_cost("paper_ingest", 5) == 1


def test_gap_map_scales_with_corpus_size():
    assert metering.base_cost("gap_map", 200) > metering.base_cost("gap_map", 20)


def test_unknown_action_is_rejected():
    from app.metering import UnknownAction

    with pytest.raises(UnknownAction):
        metering.base_cost("teleport")


# ---------------------------------------------------------------------------
# Charging behaviour, against an in-memory stand-in for Airtable
# ---------------------------------------------------------------------------
class FakeStore:
    """Just enough of `store` to exercise the charge path."""

    def __init__(self, credits: int = 1000):
        self.user = {"id": "recUSER", "credits": credits, "org_id": "", "email": "a@b.c"}
        self.orgs: dict[str, dict] = {}
        self.ledger: list[dict] = []
        self.locks: dict[str, asyncio.Lock] = {}

    async def get_user(self, user_id):
        return dict(self.user) if user_id == self.user["id"] else None

    async def get_org(self, org_id):
        org = self.orgs.get(org_id)
        return dict(org) if org else None

    async def update_user(self, user_id, **fields):
        self.user.update(fields)
        return dict(self.user)

    async def update_org(self, org_id, **fields):
        self.orgs[org_id].update(fields)
        return dict(self.orgs[org_id])

    async def add_ledger_entry(self, **entry):
        self.ledger.append(entry)
        return entry

    async def account_for(self, user):
        org_id = user.get("org_id") or ""
        if org_id and org_id in self.orgs:
            return "org", dict(self.orgs[org_id]), org_id
        return "user", dict(self.user), self.user["id"]

    def balance_lock(self, account_id):
        # Own the locks rather than delegating: `store.balance_lock` is itself
        # monkeypatched onto this method, so delegating would recurse.
        return self.locks.setdefault(account_id, asyncio.Lock())


@pytest.fixture
def fake(monkeypatch):
    fake = FakeStore()
    for name in ("get_user", "get_org", "update_user", "update_org",
                 "add_ledger_entry", "account_for", "balance_lock"):
        monkeypatch.setattr(metering.store, name, getattr(fake, name))
    return fake


@pytest.mark.asyncio
async def test_settle_debits_and_records_the_token_basis(fake):
    usage = Usage(input_tokens=20_000, output_tokens=3_000, model="claude-opus-5")
    charge = await metering.settle(fake.user, "gap_narrative", usage=usage)

    assert charge.credits > 0
    assert fake.user["credits"] == 1000 - charge.credits
    entry = fake.ledger[-1]
    assert entry["delta"] == -charge.credits
    assert entry["input_tokens"] == 20_000
    assert entry["output_tokens"] == 3_000
    assert entry["model"] == "claude-opus-5"
    assert entry["usd_cost"] == pytest.approx(usage.usd(), rel=1e-6)


@pytest.mark.asyncio
async def test_a_bigger_corpus_costs_more_to_interpret(fake):
    small = await metering.settle(
        fake.user, "gap_narrative",
        usage=Usage(input_tokens=5_000, output_tokens=1_000, model="claude-opus-5"))
    large = await metering.settle(
        fake.user, "gap_narrative",
        usage=Usage(input_tokens=400_000, output_tokens=4_000, model="claude-opus-5"))
    assert large.credits > small.credits * 5, (
        "metered pricing must track corpus size — this is the flat-fee bug"
    )


@pytest.mark.asyncio
async def test_failure_before_settle_leaves_the_balance_untouched(fake):
    """The central fix: work that never happened is never billed."""
    before = fake.user["credits"]

    async def handler():
        await metering.ensure_affordable(fake.user, "gap_narrative")
        raise RuntimeError("provider exploded")

    with pytest.raises(RuntimeError):
        await handler()

    assert fake.user["credits"] == before
    assert fake.ledger == []


@pytest.mark.asyncio
async def test_ensure_affordable_refuses_when_the_balance_is_short(fake):
    from app.metering import InsufficientCredits

    fake.user["credits"] = 1
    with pytest.raises(InsufficientCredits):
        await metering.ensure_affordable(fake.user, "gap_map", units=100)
    assert fake.ledger == [], "a refused action must not write a ledger entry"


@pytest.mark.asyncio
async def test_settle_never_drives_a_balance_negative(fake):
    fake.user["credits"] = 3
    charge = await metering.settle(
        fake.user, "draft_output",
        usage=Usage(input_tokens=500_000, output_tokens=20_000, model="claude-opus-5"))
    assert charge.balance_after == 0
    assert fake.user["credits"] == 0
    # The true cost is still recorded even though we could not collect it.
    assert fake.ledger[-1]["usd_cost"] > 0


@pytest.mark.asyncio
async def test_concurrent_charges_do_not_lose_updates(fake):
    """Airtable has no atomic increment, so the lock has to do the work.

    Without `balance_lock` these ten charges interleave read-modify-write and
    most of them vanish.
    """
    fake.user["credits"] = 1000
    charges = await asyncio.gather(*(
        metering.settle(fake.user, "gap_map", units=10) for _ in range(10)
    ))
    total = sum(c.credits for c in charges)
    assert fake.user["credits"] == 1000 - total
    assert len(fake.ledger) == 10


@pytest.mark.asyncio
async def test_lab_seats_spend_from_the_shared_pool(fake):
    fake.orgs["recORG"] = {"id": "recORG", "credits": 500, "seats": 5}
    fake.user["org_id"] = "recORG"

    charge = await metering.settle(fake.user, "gap_map", units=20)
    assert fake.orgs["recORG"]["credits"] == 500 - charge.credits
    assert fake.user["credits"] == 1000, "the seat's own balance must not be touched"
    assert fake.ledger[-1]["org_id"] == "recORG"


@pytest.mark.asyncio
async def test_grant_adds_credits_and_leaves_an_audit_trail(fake):
    new_balance = await metering.grant(fake.user, 250, "topup", "$12 bundle")
    assert new_balance == 1250
    assert fake.ledger[-1]["delta"] == 250
    assert fake.ledger[-1]["reason"] == "topup"
