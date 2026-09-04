"""Power analysis, checked against published reference values.

Every number here can be reproduced in R's `pwr` package or G*Power. That is the
point: this module replaced a "simulator" whose output was two hardcoded curves
that always confirmed the hypothesis. Its replacement has to be checkable by
anyone who doubts it, so the tests are written as external cross-checks rather
than as characterisation of whatever the code happens to do.
"""
from __future__ import annotations

import pytest

from app.science.power import (
    adjust_alpha,
    analyse_feasibility,
    minimum_detectable_effect,
    power_at,
    power_two_sample_t,
    required_n,
)

# (test, effect, expected n) — from R: pwr.t.test / pwr.r.test / pwr.2p.test /
# pwr.anova.test, each solved for n at power=0.80, alpha=0.05, two-sided.
REFERENCE = [
    ("two_sample_t", 0.2, 394),
    ("two_sample_t", 0.5, 64),
    ("two_sample_t", 0.8, 26),
    ("paired_t", 0.5, 34),
    ("correlation", 0.3, 85),
    ("two_proportions", 0.5, 63),
    ("anova", 0.25, 53),
]


@pytest.mark.parametrize("test,effect,expected", REFERENCE)
def test_sample_size_matches_r_pwr(test, effect, expected):
    assert required_n(test, effect, power=0.8, alpha=0.05, groups=3) == expected


def test_power_at_the_textbook_sample_size():
    """The canonical result: 64 per group gives 80% power at d=0.5."""
    assert power_two_sample_t(64, 0.5) == pytest.approx(0.8015, abs=5e-4)
    assert power_two_sample_t(63, 0.5) < 0.80


@pytest.mark.parametrize("test", ["two_sample_t", "paired_t", "two_proportions",
                                  "correlation", "anova"])
def test_required_n_actually_reaches_the_target(test):
    """Rounding up must never land below the requested power — a grant depends
    on this number being conservative rather than merely close."""
    for effect in (0.15, 0.3, 0.5, 0.75):
        n = required_n(test, effect, power=0.8, groups=3)
        if n is None:
            continue
        assert power_at(test, n, effect, groups=3) >= 0.8


def test_power_is_monotone_in_sample_size():
    previous = 0.0
    for n in range(4, 400):
        current = power_at("two_sample_t", n, 0.5)
        assert current >= previous - 1e-9, f"power fell between n={n-1} and n={n}"
        previous = current


def test_power_is_monotone_in_effect_size():
    previous = 0.0
    for effect in [i / 100 for i in range(1, 300)]:
        current = power_at("two_sample_t", 40, effect)
        assert current >= previous - 1e-9
        previous = current


def test_no_nan_at_extreme_effect_sizes():
    """SciPy's noncentral t returns NaN for some large noncentrality parameters.
    Power must stay a probability regardless."""
    import math

    for n in (5, 10, 30, 100):
        for effect in (0.01, 1.0, 3.0, 4.0, 5.0, 10.0):
            value = power_at("two_sample_t", n, effect)
            assert not math.isnan(value)
            assert 0.0 <= value <= 1.0


def test_minimum_detectable_effect_round_trips():
    """The MDE at n must be exactly the effect that n was sized for."""
    for target in (0.3, 0.5, 0.8):
        n = required_n("two_sample_t", target)
        mde = minimum_detectable_effect("two_sample_t", n)
        assert mde <= target + 0.02, f"MDE {mde} should not exceed the sized effect {target}"


def test_bonferroni_correction_increases_required_n():
    single = required_n("two_sample_t", 0.5, alpha=0.05)
    corrected = required_n("two_sample_t", 0.5, alpha=adjust_alpha(0.05, 8))
    assert corrected > single
    assert adjust_alpha(0.05, 1) == 0.05
    assert adjust_alpha(0.05, 5) == pytest.approx(0.01)
    assert adjust_alpha(0.05, 5, "sidak") > 0.01


def test_attrition_inflates_enrolment_not_the_analysed_sample():
    report = analyse_feasibility("two_sample_t", 0.5, attrition=0.2)
    assert report["required_n"] == 64
    assert report["required_n_enrolled"] == 80  # 64 / 0.8
    assert any("attrition" in a for a in report["assumptions"])


# ---------------------------------------------------------------------------
# The verdict — the part that has to be willing to say "don't run this"
# ---------------------------------------------------------------------------
def test_verdict_says_no_when_the_budget_cannot_reach_power():
    report = analyse_feasibility(
        "two_sample_t", effect=0.3, cost_per_unit=500, budget=10_000
    )
    assert report["feasible"] is False
    assert "not feasible" in report["verdict"].lower()
    assert report["affordable"]["minimum_detectable_effect"] > 0.3
    assert report["affordable"]["shortfall_units"] > 0


def test_verdict_says_yes_when_the_budget_is_sufficient():
    report = analyse_feasibility(
        "two_sample_t", effect=0.8, cost_per_unit=10, budget=100_000
    )
    assert report["feasible"] is True
    assert "feasible" in report["verdict"].lower()
    assert report["affordable"]["achieved_power"] >= 0.8


def test_undetectable_effect_is_refused_outright():
    report = analyse_feasibility("correlation", effect=0.0005)
    assert report["required_n"] is None
    assert report["feasible"] is False
    assert "not detectable" in report["verdict"].lower()


def test_report_always_states_its_assumptions():
    report = analyse_feasibility("two_sample_t", 0.5)
    assert report["assumptions"], "a power analysis without stated assumptions is useless"
    assert any("assumption" in a.lower() for a in report["assumptions"])
    assert "pwr" in report["method"] or "G*Power" in report["method"]
    assert report["effect_size"]["benchmark"]


def test_curve_is_ordered_and_spans_the_requirement():
    report = analyse_feasibility("two_sample_t", 0.5)
    curve = report["curve"]
    assert len(curve) > 10
    assert [p["n"] for p in curve] == sorted(p["n"] for p in curve)
    assert curve[0]["power"] < report["target_power"] < curve[-1]["power"]


@pytest.mark.parametrize("bad", [
    {"test": "telepathy"},
    {"power": 0.0},
    {"power": 1.0},
    {"alpha": 1.5},
    {"attrition": 1.0},
])
def test_invalid_input_is_rejected_not_silently_coerced(bad):
    with pytest.raises(ValueError):
        analyse_feasibility(**bad)
