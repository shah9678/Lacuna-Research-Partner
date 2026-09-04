"""The reasoning layer — and, more importantly, the limits on it.

The model's job here is **exposition, never discovery.** Every prompt below is
handed something `app.science` already computed — a void with a p-value, the
papers that border it, a power analysis — and asked to explain it against the
sources. The model is not asked where the gaps are, because it does not know,
and when asked anyway it will produce three fluent paragraphs regardless.

That constraint is the whole design. Under it a hallucination degrades into a
badly-worded sentence about a real void, rather than a confident finding about
a void that does not exist.

Two providers implement this contract — Anthropic and OpenAI. They share every
prompt and every response schema through `BaseReasoningProvider`; a provider
subclass supplies nothing but the transport in `_ask`. That split is deliberate:
the grounding rules above are the safety property of this module, and they must
not be able to drift between vendors.

Three things the previous implementation did are deliberately impossible here:

  * **No simulation.** `run_simulation` is gone. It asked the model for a
    "plausible simulated dataset", which is fabricated evidence with a chart
    around it. Design questions go to `app.science.power`, which does real
    statistics and is allowed to answer "don't run this study".

  * **No stub fallback.** Every exception used to be swallowed and answered with
    canned text — the user paid, saw a template, and was told nothing. Failures
    now raise `ProviderUnavailable`, the caller is not charged, and the error
    reaches the UI.

  * **No invented gaps.** The old provider returned the same three hardcoded
    "gaps", with hardcoded confidence scores, for every corpus in every field.
"""
from __future__ import annotations

import json
import logging

from ..config import get_settings
from .base import ProviderUnavailable

log = logging.getLogger(__name__)
settings = get_settings()

# Applies to every call. States the epistemic contract in the place the model is
# most likely to honour it.
GROUNDING_RULES = """\
You are a research partner working with a scientist who will check what you say.

Rules you must follow:
1. Ground every claim in the material provided. If you assert that something has
   not been studied, it must be because the provided corpus shows no such work —
   never because you recall none.
2. Never invent a citation, an author, a year, a dataset or a number. Refer to
   papers only by the indices given to you.
3. The geometric findings (voids, p-values, densities) were computed before you
   were called. Do not dispute, recompute or embellish them; explain them.
4. Where the evidence is thin, say so plainly. "The corpus does not settle this"
   is a valuable answer and is always preferred to a confident guess.
5. Absence of work in a corpus has several explanations: the question is open,
   it was tried and never published, or the search missed it. Distinguish them
   where you can, and flag the ambiguity where you cannot.
"""


def _usage_from(response, model: str):
    """Token counts as reported by the API — the basis for the actual charge.

    Anthropic reports `input_tokens`/`output_tokens`; OpenAI reports
    `prompt_tokens`/`completion_tokens` for the same two quantities. Reading
    both here keeps the billing path vendor-agnostic. Note that OpenAI's
    completion count *includes* reasoning tokens on the gpt-5 and o-series
    models, which is correct for us: those tokens are billed at the output rate.
    """
    from ..metering import Usage as MeteringUsage

    raw = getattr(response, "usage", None)
    first = lambda *names: next(  # noqa: E731
        (v for v in (getattr(raw, n, None) for n in names) if v is not None), 0)
    return MeteringUsage(
        input_tokens=int(first("input_tokens", "prompt_tokens")),
        output_tokens=int(first("output_tokens", "completion_tokens")),
        model=model,
        calls=1,
    )


# ---------------------------------------------------------------------------
# Response schemas — enforced by the API, so parsing cannot fail silently
# ---------------------------------------------------------------------------
def _obj(properties: dict, required: list[str]) -> dict:
    return {
        "type": "object",
        "properties": properties,
        "required": required,
        "additionalProperties": False,
    }


_STR = {"type": "string"}
_STRS = {"type": "array", "items": _STR}

GAP_NARRATIVE_SCHEMA = _obj({
    "summary": _STR,
    "voids": {"type": "array", "items": _obj({
        "void_id": _STR,
        "title": _STR,
        "what_is_missing": _STR,
        "why_it_might_be_empty": _STR,
        "evidence_paper_indices": {"type": "array", "items": {"type": "integer"}},
        "how_to_check": _STR,
    }, ["void_id", "title", "what_is_missing", "why_it_might_be_empty",
        "evidence_paper_indices", "how_to_check"])},
    "caveats": _STRS,
}, ["summary", "voids", "caveats"])

HYPOTHESIS_SCHEMA = _obj({
    "hypotheses": {"type": "array", "items": _obj({
        "statement": _STR,
        "rationale": _STR,
        "grounded_in_paper_indices": {"type": "array", "items": {"type": "integer"}},
        "how_it_could_be_wrong": _STR,
        "suggested_test": _STR,
        "suggested_effect_size": {"type": "number"},
        "effect_size_justification": _STR,
    }, ["statement", "rationale", "grounded_in_paper_indices",
        "how_it_could_be_wrong", "suggested_test", "suggested_effect_size",
        "effect_size_justification"])},
}, ["hypotheses"])

EXPERIMENT_SCHEMA = _obj({
    "hypothesis": _STR,
    "design": _obj({
        "type": _STR,
        "independent_vars": _STRS,
        "dependent_vars": _STRS,
        "controls": _STRS,
        "conditions": {"type": "array", "items": _obj(
            {"name": _STR, "note": _STR}, ["name", "note"])},
        "metrics": _STRS,
        "confounds_addressed": _STRS,
    }, ["type", "independent_vars", "dependent_vars", "controls", "conditions",
        "metrics", "confounds_addressed"]),
    "protocol": _STRS,
    "statistical_test": {"type": "string", "enum": [
        "two_sample_t", "paired_t", "two_proportions", "correlation", "anova"]},
    "expected_effect_size": {"type": "number"},
    "effect_size_reasoning": _STR,
    "planned_comparisons": {"type": "integer"},
    "expected_attrition": {"type": "number"},
    "cost_drivers": _STRS,
}, ["hypothesis", "design", "protocol", "statistical_test",
    "expected_effect_size", "effect_size_reasoning", "planned_comparisons",
    "expected_attrition", "cost_drivers"])

EXPLAIN_SCHEMA = _obj({
    "headline": _STR,
    "plain": _STR,
    "what_is_established": _STRS,
    "what_is_still_open": _STRS,
    "next_steps": _STRS,
    "confidence": _STR,
    "confidence_reasoning": _STR,
}, ["headline", "plain", "what_is_established", "what_is_still_open",
    "next_steps", "confidence", "confidence_reasoning"])

DRAFT_SCHEMA = _obj({
    "format": _STR,
    "title": _STR,
    "sections": {"type": "array", "items": _obj(
        {"heading": _STR, "body": _STR}, ["heading", "body"])},
    "citation_indices": {"type": "array", "items": {"type": "integer"}},
    "claims_needing_verification": _STRS,
}, ["format", "title", "sections", "citation_indices",
    "claims_needing_verification"])


# ---------------------------------------------------------------------------
# Corpus rendering — indices are the only handle the model gets on a paper
# ---------------------------------------------------------------------------
def render_corpus(papers: list[dict], include_sections: bool = True,
                  abstract_chars: int = 900) -> str:
    """Papers as an indexed list.

    The model is only ever allowed to reference a paper by its index, which
    makes a fabricated citation structurally impossible: an index either maps to
    a real record in the project or it is out of range and gets rejected.
    """
    lines = []
    for i, paper in enumerate(papers):
        venue = paper.get("venue") or paper.get("source", "")
        year = paper.get("year") or "n.d."
        cites = paper.get("citation_count") or 0
        lines.append(f"[{i}] {paper.get('title', '')} ({year}, {venue}) — {cites} citations")
        abstract = (paper.get("abstract") or "").strip()
        if abstract:
            lines.append(f"    abstract: {abstract[:abstract_chars]}")
        if include_sections:
            sections = paper.get("sections") or {}
            for key in ("limitations", "future_work"):
                text = (sections.get(key) or "").strip()
                if text:
                    lines.append(f"    {key.replace('_', ' ')} (author's own words): {text[:900]}")
        if paper.get("is_retracted"):
            lines.append("    *** RETRACTED — do not rely on this work ***")
    return "\n".join(lines)


def _validate_indices(values, limit: int) -> list[int]:
    """Drop any paper index the model produced that does not exist."""
    return sorted({int(v) for v in (values or []) if isinstance(v, (int, float)) and 0 <= int(v) < limit})


class BaseReasoningProvider:
    """Prompts, schemas and validation, shared by every vendor.

    Subclasses implement exactly one method — `_ask(system, user, schema)` —
    returning `(parsed_dict, Usage)`. Everything that decides *what the model is
    asked* and *what it is allowed to say* lives here, so switching provider
    cannot quietly change the epistemic contract.
    """

    name = "base"

    async def _ask(self, system: str, user: str, schema: dict,
                   max_tokens: int = 8000) -> tuple[dict, object]:
        raise NotImplementedError

    # -- Narrate the computed gap map -------------------------------------
    async def narrate_gaps(self, question: str, gap_map: dict, papers: list[dict]):
        voids = gap_map.get("voids", []) + gap_map.get("channels", [])
        if not voids:
            raise ProviderUnavailable("There are no computed voids to interpret.")

        described = []
        for void in voids:
            borders = void.get("bordering_paper_indices", [])
            described.append({
                "void_id": void["id"],
                "kind": void.get("kind", "interior_void"),
                "p_value": void.get("p_value"),
                "enclosure": void.get("enclosure"),
                "area_fraction": void.get("area_fraction"),
                "bordering_paper_indices": borders,
                "vocabulary_on_one_side": void.get("flank_a_terms", []),
                "vocabulary_on_the_other": void.get("flank_b_terms", []),
            })

        system = (
            "A density analysis of the user's corpus has already located the empty "
            "regions and tested each against a spatial null model. You are given "
            "those results and the papers that border each one.\n\n"
            "For each void, explain what kind of work would sit there and is not "
            "there, in the specific vocabulary of the two flanking literatures. "
            "Then give the most likely reason it is empty — genuinely open, "
            "attempted and unpublished, or outside the search — and say how the "
            "researcher could tell which in an afternoon.\n\n"
            "An 'unbridged_channel' means two literatures with no work between "
            "them; treat that as a question about whether they should be "
            "connected at all, not as an assumption that they should. Frequently "
            "the space between two fields is empty for an excellent reason, and "
            "saying so is the useful answer."
        )
        user = (
            f"Research question: {question}\n\n"
            f"Computed voids:\n{json.dumps(described, indent=2)}\n\n"
            f"Corpus ({len(papers)} papers):\n{render_corpus(papers)}"
        )
        result, usage = await self._ask(system, user, GAP_NARRATIVE_SCHEMA)

        valid_ids = {v["id"] for v in voids}
        result["voids"] = [
            {**v, "evidence_paper_indices":
                _validate_indices(v.get("evidence_paper_indices"), len(papers))}
            for v in result.get("voids", [])
            if v.get("void_id") in valid_ids
        ]
        return result, usage

    # -- Hypotheses grounded in one specific void -------------------------
    async def generate_hypotheses(self, question: str, gap: dict, papers: list[dict]):
        system = (
            "Turn one computed gap into falsifiable hypotheses.\n\n"
            "Each hypothesis must: state a specific, measurable claim; cite the "
            "corpus papers that motivate it by index; describe the observation "
            "that would refute it; and propose an effect size with a reason for "
            "that magnitude drawn from the effect sizes reported in the "
            "bordering papers. If the corpus gives no basis for an effect size, "
            "say so in the justification rather than inventing a plausible number "
            "— the user's power analysis depends on it, and a fabricated effect "
            "size produces a study sized for nothing."
        )
        user = (
            f"Research question: {question}\n\n"
            f"The gap:\n{json.dumps(gap, indent=2)[:4000]}\n\n"
            f"Corpus:\n{render_corpus(papers)}"
        )
        result, usage = await self._ask(system, user, HYPOTHESIS_SCHEMA)
        for hypothesis in result.get("hypotheses", []):
            hypothesis["grounded_in_paper_indices"] = _validate_indices(
                hypothesis.get("grounded_in_paper_indices"), len(papers))
        return result, usage

    # -- Experiment design, parameterised for the power analysis ----------
    async def design_experiment(self, hypothesis: str, context: dict):
        system = (
            "Design an experiment that could falsify the hypothesis.\n\n"
            "Alongside the protocol, return the parameters needed to compute "
            "statistical power: which test applies, the effect size worth "
            "detecting, how many comparisons the protocol actually runs "
            "(count them — reviewers do), and the attrition you expect.\n\n"
            "Those parameters feed an exact power calculation the user will see "
            "next, which may well conclude the study is not worth running. Choose "
            "them to be defensible, not encouraging."
        )
        papers = context.get("papers", [])
        user = (
            f"Hypothesis: {hypothesis}\n\n"
            f"Research question: {context.get('question', '')}\n\n"
            f"Corpus:\n{render_corpus(papers, include_sections=False)}"
        )
        return await self._ask(system, user, EXPERIMENT_SCHEMA)

    # -- Synthesis --------------------------------------------------------
    async def explain_findings(self, artifacts: list[dict]):
        system = (
            "Summarise where this project stands for a smart non-specialist.\n\n"
            "Separate what the analysis established from what remains open. The "
            "gap map is a statement about publication density, and the power "
            "analysis is a statement about what a study could detect — neither "
            "is a finding about the world, and the summary must not imply "
            "otherwise. Justify the confidence level you give."
        )
        user = f"Project artifacts:\n{json.dumps(artifacts, indent=2)[:20000]}"
        return await self._ask(system, user, EXPLAIN_SCHEMA)

    # -- Document drafting ------------------------------------------------
    async def draft_output(self, fmt: str, question: str, papers: list[dict],
                           artifacts: dict):
        descriptions = {
            "grant_aims": "an NSF-style Specific Aims page",
            "related_work": "a Related Work section",
            "prereg": "an OSF-style preregistration",
        }
        system = (
            f"Draft {descriptions.get(fmt, fmt)} from this project's computed artifacts.\n\n"
            "Cite corpus papers only by their index in square brackets, e.g. [3]. "
            "Never write a citation for a paper that is not in the list.\n\n"
            "Report the gap analysis as what it is: a density analysis of the "
            "corpus, with its p-value, not a proof that a question is unexplored. "
            "Where a power analysis exists, state the sample size and the effect "
            "it is sized for.\n\n"
            "Finally, list every claim in your draft that the author must verify "
            "before submitting. Be thorough and specific; this list is the part "
            "that keeps them out of trouble."
        )
        user = (
            f"Format: {fmt}\nResearch question: {question}\n\n"
            f"Corpus:\n{render_corpus(papers, include_sections=False)}\n\n"
            f"Computed artifacts:\n{json.dumps(artifacts, indent=2)[:20000]}"
        )
        result, usage = await self._ask(system, user, DRAFT_SCHEMA, max_tokens=12000)
        indices = _validate_indices(result.get("citation_indices"), len(papers))
        result["citations"] = [
            {
                "key": f"[{i}]",
                "title": papers[i].get("title", ""),
                "authors": papers[i].get("authors", ""),
                "year": papers[i].get("year", ""),
                "venue": papers[i].get("venue", ""),
                "doi": papers[i].get("doi", ""),
                "url": papers[i].get("url", ""),
            }
            for i in indices
        ]
        result["word_count"] = sum(
            len((s.get("body") or "").split()) for s in result.get("sections", []))
        return result, usage


class AnthropicReasoningProvider(BaseReasoningProvider):
    """Claude, constrained to explaining what was computed."""

    name = "anthropic"

    def __init__(self):
        import anthropic  # lazy: the no-LLM path must not require the package

        if not settings.anthropic_api_key:
            raise ProviderUnavailable("ANTHROPIC_API_KEY is not set.")
        self._client = anthropic.AsyncAnthropic(api_key=settings.anthropic_api_key)
        self._model = settings.anthropic_model

    async def _ask(self, system, user, schema, max_tokens=8000):
        try:
            response = await self._client.messages.create(
                model=self._model,
                max_tokens=max_tokens,
                system=GROUNDING_RULES + "\n" + system,
                thinking={"type": "adaptive"},
                output_config={
                    "effort": settings.anthropic_effort,
                    "format": {"type": "json_schema", "schema": schema},
                },
                messages=[{"role": "user", "content": user}],
            )
        except Exception as exc:
            log.warning("Anthropic call failed: %s", exc)
            raise ProviderUnavailable(f"The reasoning provider failed: {exc}") from exc

        if getattr(response, "stop_reason", None) == "refusal":
            raise ProviderUnavailable(
                "The reasoning provider declined this request. Nothing was charged."
            )

        text = next((b.text for b in response.content if getattr(b, "type", "") == "text"), "")
        try:
            return json.loads(text), _usage_from(response, self._model)
        except json.JSONDecodeError as exc:
            raise ProviderUnavailable(f"Malformed response from the model: {exc}") from exc


class OpenAIReasoningProvider(BaseReasoningProvider):
    """GPT, under exactly the same constraints as the Anthropic path.

    Two API quirks are handled here rather than leaking into the shared code:

    * The reasoning models (gpt-5*, o3, o4) take `max_completion_tokens` instead
      of `max_tokens`, and reject `temperature`. Sending the wrong one is a 400,
      so the parameter name is chosen from the model id.

    * Structured outputs are requested with `response_format`, and strict mode
      requires every object to list all of its properties in `required` and set
      `additionalProperties: false`. The schemas in this module already satisfy
      that because `_obj` builds them that way — which is why they can be shared
      between vendors unchanged.
    """

    name = "openai"

    #: Models that use the reasoning-style parameter set.
    _REASONING_PREFIXES = ("gpt-5", "o1", "o3", "o4")

    def __init__(self):
        import openai  # lazy: only needed when this provider is selected

        if not settings.openai_api_key:
            raise ProviderUnavailable(
                "No OpenAI key is set. Add OPENAI_API_KEY (or CHATGPT_API_KEY) to "
                "backend/.env."
            )
        self._client = openai.AsyncOpenAI(api_key=settings.openai_api_key)
        self._model = settings.openai_model

    @property
    def _is_reasoning_model(self) -> bool:
        return self._model.startswith(self._REASONING_PREFIXES)

    async def _ask(self, system, user, schema, max_tokens=8000):
        kwargs = {
            "model": self._model,
            "messages": [
                {"role": "system", "content": GROUNDING_RULES + "\n" + system},
                {"role": "user", "content": user},
            ],
            "response_format": {
                "type": "json_schema",
                "json_schema": {"name": "lacuna_result", "strict": True, "schema": schema},
            },
        }
        if self._is_reasoning_model:
            kwargs["max_completion_tokens"] = max_tokens
            if settings.openai_effort:
                kwargs["reasoning_effort"] = settings.openai_effort
        else:
            kwargs["max_tokens"] = max_tokens
            kwargs["temperature"] = 0.2

        try:
            response = await self._client.chat.completions.create(**kwargs)
        except Exception as exc:
            log.warning("OpenAI call failed: %s", exc)
            # Quota exhaustion is the one failure worth naming explicitly: an
            # OpenAI *API* balance is separate from a ChatGPT subscription, and
            # people reasonably expect one to cover the other.
            detail = str(exc)
            if "insufficient_quota" in detail or "credit balance" in detail.lower():
                raise ProviderUnavailable(
                    "The OpenAI account has no API credits. A ChatGPT Plus or Pro "
                    "subscription does not include API usage — they are billed "
                    "separately. Add credits at platform.openai.com/settings/"
                    "organization/billing. Nothing was charged here."
                ) from exc
            raise ProviderUnavailable(f"The reasoning provider failed: {exc}") from exc

        choice = response.choices[0]
        if getattr(choice.message, "refusal", None):
            raise ProviderUnavailable(
                f"The model declined this request: {choice.message.refusal}. "
                "Nothing was charged."
            )
        if choice.finish_reason == "length":
            raise ProviderUnavailable(
                "The model hit its output limit before finishing. Nothing was charged."
            )

        try:
            return json.loads(choice.message.content), _usage_from(response, self._model)
        except (json.JSONDecodeError, TypeError) as exc:
            raise ProviderUnavailable(f"Malformed response from the model: {exc}") from exc


PROVIDERS = {
    "anthropic": AnthropicReasoningProvider,
    "openai": OpenAIReasoningProvider,
}


def get_reasoning_provider():
    """The configured provider, or a clear error.

    There is no offline substitute and no silent failover between vendors. If
    the selected provider is down, that is what the user is told — quietly
    answering with a different model would make the output unreproducible and
    the charge unexplainable.
    """
    factory = PROVIDERS.get(settings.llm_provider)
    if factory is None:
        raise ProviderUnavailable(
            "No reasoning provider is configured. Set LLM_PROVIDER to 'anthropic' "
            "or 'openai' in backend/.env, with the matching API key. The gap map, "
            "the power analysis and all discovery work without one — only the "
            "written interpretation needs a model."
        )
    return factory()


def reasoning_available() -> bool:
    if settings.llm_provider == "anthropic":
        return bool(settings.anthropic_api_key)
    if settings.llm_provider == "openai":
        return bool(settings.openai_api_key)
    return False


def active_model() -> str | None:
    """Which model this deployment would actually call, for /health and the UI."""
    if not reasoning_available():
        return None
    return settings.openai_model if settings.llm_provider == "openai" else settings.anthropic_model
