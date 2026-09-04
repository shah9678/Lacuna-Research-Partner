"""Design feasibility: statistical power, sample size, and what you can afford.

This replaces the "simulate the result" feature, which produced fabricated data
that always confirmed the hypothesis. What a researcher actually needs before
committing a budget is not a fake result — it is an answer to three questions
a reviewer will certainly ask:

  1. How many subjects/runs do I need to detect the effect I care about?
  2. Given what I can actually afford, what is the smallest effect I could
     detect? (the minimum detectable effect, MDE)
  3. Is that effect small enough to be scientifically interesting — or am I
     about to run a study that cannot answer its own question?

All of it is standard frequentist power analysis (Cohen 1988) computed with
noncentral distributions, not normal approximations, so the numbers hold at the
small sample sizes where approximations break and where real studies live.

Nothing here calls an LLM. Given the same inputs it returns the same output, and
every number can be checked against G*Power or `pwr` in R.
"""
from __future__ import annotations

import math

from scipy import optimize, stats

# Cohen's conventional benchmarks. Reported as context, flagged as conventions
# rather than laws — they are field-dependent and widely over-applied.
COHEN_D = {"small": 0.2, "medium": 0.5, "large": 0.8}
COHEN_H = {"small": 0.2, "medium": 0.5, "large": 0.8}
COHEN_F = {"small": 0.1, "medium": 0.25, "large": 0.4}
COHEN_R = {"small": 0.1, "medium": 0.3, "large": 0.5}

TESTS = ("two_sample_t", "paired_t", "two_proportions", "correlation", "anova")

_MAX_N = 2_000_000


def _finite(value: float) -> float:
    """SciPy's noncentral t returns NaN for some large noncentrality parameters.

    The affected term is always the wrong-sign tail — the probability of a
    significant result in the *opposite* direction to a very large true effect.
    It is negligible wherever it is computable (order 1e-36), so treating a NaN
    there as zero is correct rather than merely convenient.
    """
    return 0.0 if math.isnan(value) else value


def _clamp01(value: float) -> float:
    return min(1.0, max(0.0, value))


# ---------------------------------------------------------------------------
# Power functions — power given n
# ---------------------------------------------------------------------------
def power_two_sample_t(n_per_group: float, d: float, alpha: float = 0.05,
                       two_sided: bool = True) -> float:
    """Independent-samples t-test, equal group sizes. Exact (noncentral t)."""
    if n_per_group < 2:
        return 0.0
    df = 2 * (n_per_group - 1)
    ncp = abs(d) * math.sqrt(n_per_group / 2)
    if two_sided:
        crit = stats.t.ppf(1 - alpha / 2, df)
        return _clamp01(
            _finite(stats.nct.sf(crit, df, ncp)) + _finite(stats.nct.cdf(-crit, df, ncp))
        )
    crit = stats.t.ppf(1 - alpha, df)
    return _clamp01(_finite(stats.nct.sf(crit, df, ncp)))


def power_paired_t(n_pairs: float, d: float, alpha: float = 0.05,
                   two_sided: bool = True) -> float:
    """Paired t-test. `d` is the standardised mean *difference*."""
    if n_pairs < 2:
        return 0.0
    df = n_pairs - 1
    ncp = abs(d) * math.sqrt(n_pairs)
    if two_sided:
        crit = stats.t.ppf(1 - alpha / 2, df)
        return _clamp01(
            _finite(stats.nct.sf(crit, df, ncp)) + _finite(stats.nct.cdf(-crit, df, ncp))
        )
    crit = stats.t.ppf(1 - alpha, df)
    return _clamp01(_finite(stats.nct.sf(crit, df, ncp)))


def power_two_proportions(n_per_group: float, h: float, alpha: float = 0.05,
                          two_sided: bool = True) -> float:
    """Two independent proportions, via Cohen's arcsine-transformed h."""
    if n_per_group < 2:
        return 0.0
    se_scale = math.sqrt(n_per_group / 2)
    z = abs(h) * se_scale
    crit = stats.norm.ppf(1 - alpha / 2) if two_sided else stats.norm.ppf(1 - alpha)
    power = _finite(stats.norm.sf(crit - z))
    if two_sided:
        power += _finite(stats.norm.cdf(-crit - z))
    return _clamp01(power)


def power_correlation(n: float, r: float, alpha: float = 0.05,
                      two_sided: bool = True) -> float:
    """Test of a single Pearson correlation against zero (Fisher z)."""
    if n < 4 or abs(r) >= 1:
        return 0.0
    z_r = 0.5 * math.log((1 + abs(r)) / (1 - abs(r)))
    se = 1 / math.sqrt(n - 3)
    crit = stats.norm.ppf(1 - alpha / 2) if two_sided else stats.norm.ppf(1 - alpha)
    power = _finite(stats.norm.sf(crit - z_r / se))
    if two_sided:
        power += _finite(stats.norm.cdf(-crit - z_r / se))
    return _clamp01(power)


def power_anova(n_per_group: float, f: float, groups: int = 3,
                alpha: float = 0.05) -> float:
    """One-way ANOVA omnibus F test. Exact (noncentral F)."""
    if n_per_group < 2 or groups < 2:
        return 0.0
    total = n_per_group * groups
    df1 = groups - 1
    df2 = total - groups
    if df2 < 1:
        return 0.0
    ncp = (f**2) * total
    crit = stats.f.ppf(1 - alpha, df1, df2)
    return _clamp01(_finite(stats.ncf.sf(crit, df1, df2, ncp)))


_POWER_FNS = {
    "two_sample_t": lambda n, e, a, ts, g: power_two_sample_t(n, e, a, ts),
    "paired_t": lambda n, e, a, ts, g: power_paired_t(n, e, a, ts),
    "two_proportions": lambda n, e, a, ts, g: power_two_proportions(n, e, a, ts),
    "correlation": lambda n, e, a, ts, g: power_correlation(n, e, a, ts),
    "anova": lambda n, e, a, ts, g: power_anova(n, e, g, a),
}

_EFFECT_LABEL = {
    "two_sample_t": "Cohen's d",
    "paired_t": "Cohen's d (paired)",
    "two_proportions": "Cohen's h",
    "correlation": "Pearson r",
    "anova": "Cohen's f",
}

_UNIT_LABEL = {
    "two_sample_t": "per group",
    "paired_t": "pairs",
    "two_proportions": "per group",
    "correlation": "total",
    "anova": "per group",
}


def power_at(test: str, n: float, effect: float, alpha: float = 0.05,
             two_sided: bool = True, groups: int = 3) -> float:
    if test not in _POWER_FNS:
        raise ValueError(f"unknown test '{test}'; expected one of {TESTS}")
    return _POWER_FNS[test](n, effect, alpha, two_sided, groups)


# ---------------------------------------------------------------------------
# Inversions — solve for n, solve for the detectable effect
# ---------------------------------------------------------------------------
def required_n(test: str, effect: float, power: float = 0.8, alpha: float = 0.05,
               two_sided: bool = True, groups: int = 3) -> int | None:
    """Smallest n reaching the target power. None if it exceeds any sane budget."""
    if effect == 0:
        return None

    def deficit(n: float) -> float:
        return power_at(test, n, effect, alpha, two_sided, groups) - power

    lo = 4.0
    if deficit(lo) >= 0:
        # Even the minimum is enough; walk down to find where it stops being so.
        for n in range(4, 40):
            if power_at(test, n, effect, alpha, two_sided, groups) >= power:
                return n
        return 4

    hi = lo
    while hi < _MAX_N:
        hi *= 2
        if deficit(hi) >= 0:
            break
    else:
        return None

    exact = optimize.brentq(deficit, lo, hi, xtol=0.01)
    n = math.ceil(exact)
    # brentq works on a continuous relaxation; step up if rounding lost us the target.
    while n < _MAX_N and power_at(test, n, effect, alpha, two_sided, groups) < power:
        n += 1
    return int(n)


def minimum_detectable_effect(test: str, n: float, power: float = 0.8,
                              alpha: float = 0.05, two_sided: bool = True,
                              groups: int = 3) -> float | None:
    """The smallest effect this n can detect at the target power.

    This is the number that decides whether an affordable study is worth running.
    """
    if n < 4:
        return None
    ceiling = 0.99 if test == "correlation" else 5.0

    def deficit(e: float) -> float:
        return power_at(test, n, e, alpha, two_sided, groups) - power

    if deficit(ceiling) < 0:
        return None
    lo = 1e-4
    if deficit(lo) >= 0:
        return round(lo, 4)
    return round(float(optimize.brentq(deficit, lo, ceiling, xtol=1e-4)), 4)


def adjust_alpha(alpha: float, comparisons: int, method: str = "bonferroni") -> float:
    """Family-wise alpha correction.

    Grant reviewers notice when a power analysis ignores the fact that the
    protocol runs eight comparisons. Bonferroni is conservative; Sidak is exact
    for independent tests.
    """
    comparisons = max(1, int(comparisons))
    if comparisons == 1:
        return alpha
    if method == "sidak":
        return 1 - (1 - alpha) ** (1 / comparisons)
    return alpha / comparisons


def _benchmark(test: str, effect: float) -> str:
    table = {
        "two_sample_t": COHEN_D, "paired_t": COHEN_D,
        "two_proportions": COHEN_H, "correlation": COHEN_R, "anova": COHEN_F,
    }[test]
    e = abs(effect)
    if e < table["small"]:
        return "below Cohen's 'small' benchmark"
    if e < table["medium"]:
        return "around Cohen's 'small' benchmark"
    if e < table["large"]:
        return "around Cohen's 'medium' benchmark"
    return "at or above Cohen's 'large' benchmark"


# ---------------------------------------------------------------------------
# The product-level entry point
# ---------------------------------------------------------------------------
def analyse_feasibility(
    test: str = "two_sample_t",
    effect: float = 0.5,
    power: float = 0.8,
    alpha: float = 0.05,
    two_sided: bool = True,
    groups: int = 3,
    comparisons: int = 1,
    cost_per_unit: float | None = None,
    budget: float | None = None,
    attrition: float = 0.0,
) -> dict:
    """Full feasibility report for one proposed comparison.

    Returns the required sample size, a power curve, the effect the study could
    actually detect at the affordable size, and a verdict that is allowed to say
    "don't run this".
    """
    if test not in TESTS:
        raise ValueError(f"unknown test '{test}'; expected one of {TESTS}")
    if not 0 < power < 1:
        raise ValueError("power must be strictly between 0 and 1")
    if not 0 < alpha < 1:
        raise ValueError("alpha must be strictly between 0 and 1")
    if not 0 <= attrition < 1:
        raise ValueError("attrition must be in [0, 1)")

    alpha_adj = adjust_alpha(alpha, comparisons)
    n_needed = required_n(test, effect, power, alpha_adj, two_sided, groups)

    # Recruit extra to survive dropout: n_enrolled * (1 - attrition) = n_analysed.
    def inflate(n: int | None) -> int | None:
        if n is None:
            return None
        return math.ceil(n / (1 - attrition)) if attrition else n

    n_enrol = inflate(n_needed)
    units_per_n = {"two_sample_t": 2, "two_proportions": 2, "anova": groups}.get(test, 1)
    total_units = n_enrol * units_per_n if n_enrol else None

    report: dict = {
        "test": test,
        "effect_size": {
            "value": effect,
            "metric": _EFFECT_LABEL[test],
            "benchmark": _benchmark(test, effect),
        },
        "target_power": power,
        "alpha": alpha,
        "alpha_adjusted": round(alpha_adj, 6),
        "comparisons": comparisons,
        "two_sided": two_sided,
        "groups": groups if test == "anova" else None,
        "attrition": attrition,
        "required_n": n_needed,
        "required_n_label": _UNIT_LABEL[test],
        "required_n_enrolled": n_enrol,
        "total_units": total_units,
        "curve": [],
        "affordable": None,
        "verdict": "",
        "assumptions": [
            "Effect size is an assumption you are supplying, not a measurement — "
            "the whole analysis is only as good as it.",
            "Equal group sizes and equal variances.",
            f"Two-sided test at alpha={alpha}" if two_sided else f"One-sided test at alpha={alpha}",
        ],
        "method": "Noncentral-distribution power analysis (Cohen 1988). "
                  "Reproducible in G*Power or R's pwr package.",
    }
    if comparisons > 1:
        report["assumptions"].append(
            f"Bonferroni-adjusted for {comparisons} comparisons "
            f"(alpha={alpha_adj:.5f} per test)."
        )
    if attrition:
        report["assumptions"].append(
            f"{attrition:.0%} attrition — enrol {n_enrol} to analyse {n_needed}."
        )

    if n_needed is None:
        report["verdict"] = (
            f"An effect this small ({effect}, {_EFFECT_LABEL[test]}) is not detectable at "
            f"{power:.0%} power within any realistic sample size. Either the effect you are "
            "chasing is larger than you assumed, or this design cannot test it — change the "
            "measurement, not the sample size."
        )
        report["feasible"] = False
        return report

    # Power curve around the requirement, for the chart.
    lo = max(4, int(n_needed * 0.2))
    hi = max(lo + 10, int(n_needed * 2.2))
    step = max(1, (hi - lo) // 28)
    report["curve"] = [
        {"n": n, "power": round(power_at(test, n, effect, alpha_adj, two_sided, groups), 4)}
        for n in range(lo, hi + 1, step)
    ]

    # Budget reality check — the part that answers "is this worth chasing".
    if cost_per_unit is not None and budget is not None and cost_per_unit > 0:
        affordable_units = int(budget // cost_per_unit)
        affordable_n = int(affordable_units // units_per_n)
        analysed_n = int(affordable_n * (1 - attrition)) if attrition else affordable_n
        mde = minimum_detectable_effect(test, analysed_n, power, alpha_adj, two_sided, groups)
        achieved = power_at(test, analysed_n, effect, alpha_adj, two_sided, groups) \
            if analysed_n >= 4 else 0.0
        report["affordable"] = {
            "budget": budget,
            "cost_per_unit": cost_per_unit,
            "affordable_units": affordable_units,
            "affordable_n": affordable_n,
            "analysed_n": analysed_n,
            "achieved_power": round(achieved, 4),
            "minimum_detectable_effect": mde,
            "cost_of_required_design": round(total_units * cost_per_unit, 2) if total_units else None,
            "shortfall_units": max(0, (total_units or 0) - affordable_units),
        }
        if achieved >= power:
            report["verdict"] = (
                f"Feasible. You can afford {affordable_n} {_UNIT_LABEL[test]}, the design needs "
                f"{n_enrol}, and at that size you reach {achieved:.0%} power. Run it."
            )
            report["feasible"] = True
        elif mde is None:
            report["verdict"] = (
                f"Underpowered beyond rescue. {analysed_n} {_UNIT_LABEL[test]} cannot detect any "
                "effect at your target power. This study would be uninformative whatever it returns."
            )
            report["feasible"] = False
        else:
            report["verdict"] = (
                f"Not feasible as specified. Detecting {effect} needs {n_enrol} "
                f"{_UNIT_LABEL[test]} (about "
                f"{report['affordable']['cost_of_required_design']:,.0f}), but the budget covers "
                f"{affordable_n} — giving {achieved:.0%} power. At that size the smallest effect "
                f"you could detect is {mde} ({_benchmark(test, mde)}). If an effect that large "
                "would be a real finding in your field, the study is still worth running. If not, "
                "a null result here will tell you nothing, and the money is better spent on a "
                "more sensitive measurement."
            )
            report["feasible"] = False
    else:
        report["verdict"] = (
            f"Detecting an effect of {effect} ({_EFFECT_LABEL[test]}, {_benchmark(test, effect)}) "
            f"at {power:.0%} power requires {n_needed} {_UNIT_LABEL[test]}"
            + (f" — enrol {n_enrol} to survive {attrition:.0%} attrition." if attrition else ".")
            + " Add your per-unit cost and budget to see whether that is affordable and, if not, "
              "what you could still detect."
        )
        report["feasible"] = None

    return report
