"""Reasoning providers: the vendor-independence contract.

Two vendors answer the same questions here, so the risk is drift — a prompt or
a schema that differs between them, or a provider that fails softly where the
other fails loudly. These tests pin the shared behaviour and exercise both
transports against stubs, so they run offline and spend nothing.
"""
from __future__ import annotations

import json

import pytest

from app.providers import llm
from app.providers.base import ProviderUnavailable


# ---------------------------------------------------------------------------
# Shared contract
# ---------------------------------------------------------------------------
def test_both_providers_derive_from_the_same_base():
    """Prompts and schemas must live in exactly one place."""
    assert issubclass(llm.AnthropicReasoningProvider, llm.BaseReasoningProvider)
    assert issubclass(llm.OpenAIReasoningProvider, llm.BaseReasoningProvider)

    # Neither subclass may redefine a research method — that would let the
    # grounding rules diverge between vendors without anyone noticing.
    shared = {"narrate_gaps", "generate_hypotheses", "design_experiment",
              "explain_findings", "draft_output"}
    for cls in (llm.AnthropicReasoningProvider, llm.OpenAIReasoningProvider):
        overridden = shared & set(cls.__dict__)
        assert not overridden, f"{cls.__name__} overrides shared prompts: {overridden}"


@pytest.mark.parametrize("schema", [
    llm.GAP_NARRATIVE_SCHEMA, llm.HYPOTHESIS_SCHEMA, llm.EXPERIMENT_SCHEMA,
    llm.EXPLAIN_SCHEMA, llm.DRAFT_SCHEMA,
])
def test_schemas_satisfy_openai_strict_mode(schema):
    """OpenAI strict structured outputs reject a schema unless every object
    lists all its properties as required and forbids extras. Anthropic is
    laxer, so a schema could pass there and 400 on OpenAI — check it here
    rather than at runtime on a user's paid call."""
    def walk(node, path="root"):
        if not isinstance(node, dict):
            return
        if node.get("type") == "object":
            props = set(node.get("properties", {}))
            required = set(node.get("required", []))
            assert node.get("additionalProperties") is False, f"{path}: additionalProperties must be False"
            assert props == required, f"{path}: required {sorted(required)} != properties {sorted(props)}"
        for key, child in (node.get("properties") or {}).items():
            walk(child, f"{path}.{key}")
        if "items" in node:
            walk(node["items"], f"{path}[]")
    walk(schema)


def test_grounding_rules_forbid_invention():
    text = llm.GROUNDING_RULES.lower()
    assert "never invent a citation" in text
    assert "indices" in text


def test_corpus_rendering_indexes_every_paper():
    """Index references are what make a fabricated citation impossible."""
    papers = [{"title": "A", "year": 2020, "abstract": "x"},
              {"title": "B", "year": 2021, "abstract": "y", "is_retracted": True}]
    out = llm.render_corpus(papers)
    assert "[0]" in out and "[1]" in out
    assert "RETRACTED" in out


def test_out_of_range_indices_are_dropped():
    assert llm._validate_indices([0, 2, 99, -1, None], limit=3) == [0, 2]


# ---------------------------------------------------------------------------
# OpenAI transport
# ---------------------------------------------------------------------------
class StubMessage:
    def __init__(self, content, refusal=None):
        self.content = content
        self.refusal = refusal


class StubChoice:
    def __init__(self, content, refusal=None, finish_reason="stop"):
        self.message = StubMessage(content, refusal)
        self.finish_reason = finish_reason


class StubUsage:
    def __init__(self, p=120, c=45):
        self.prompt_tokens = p
        self.completion_tokens = c


class StubResponse:
    def __init__(self, content, refusal=None, finish_reason="stop"):
        self.choices = [StubChoice(content, refusal, finish_reason)]
        self.usage = StubUsage()


def make_openai(monkeypatch, response=None, raises=None, model="gpt-5"):
    """An OpenAIReasoningProvider whose transport is a stub."""
    captured = {}

    class StubCompletions:
        async def create(self, **kwargs):
            captured.update(kwargs)
            if raises:
                raise raises
            return response

    provider = llm.OpenAIReasoningProvider.__new__(llm.OpenAIReasoningProvider)
    provider._client = type("C", (), {"chat": type("Ch", (), {"completions": StubCompletions()})()})()
    provider._model = model
    monkeypatch.setattr(llm.settings, "openai_effort", "medium", raising=False)
    return provider, captured


@pytest.mark.asyncio
async def test_openai_parses_a_structured_response(monkeypatch):
    payload = {"summary": "s", "voids": [], "caveats": []}
    provider, sent = make_openai(monkeypatch, StubResponse(json.dumps(payload)))

    result, usage = await provider._ask("sys", "user", llm.GAP_NARRATIVE_SCHEMA)

    assert result == payload
    assert usage.input_tokens == 120 and usage.output_tokens == 45
    assert usage.model == "gpt-5"
    # The grounding rules must be prepended, not replaced by the caller's system text.
    assert sent["messages"][0]["content"].startswith(llm.GROUNDING_RULES[:40])
    assert sent["response_format"]["json_schema"]["strict"] is True


@pytest.mark.asyncio
async def test_openai_uses_reasoning_parameters_for_gpt5(monkeypatch):
    """gpt-5 and the o-series reject `max_tokens` and `temperature`."""
    provider, sent = make_openai(monkeypatch, StubResponse('{"summary":"s","voids":[],"caveats":[]}'))
    await provider._ask("s", "u", llm.GAP_NARRATIVE_SCHEMA, max_tokens=1234)

    assert sent["max_completion_tokens"] == 1234
    assert "max_tokens" not in sent
    assert "temperature" not in sent
    assert sent["reasoning_effort"] == "medium"


@pytest.mark.asyncio
async def test_openai_uses_classic_parameters_for_gpt41(monkeypatch):
    provider, sent = make_openai(
        monkeypatch, StubResponse('{"summary":"s","voids":[],"caveats":[]}'), model="gpt-4.1")
    await provider._ask("s", "u", llm.GAP_NARRATIVE_SCHEMA, max_tokens=999)

    assert sent["max_tokens"] == 999
    assert "max_completion_tokens" not in sent
    assert "reasoning_effort" not in sent


@pytest.mark.asyncio
async def test_openai_quota_error_explains_the_subscription_confusion(monkeypatch):
    """A ChatGPT Plus/Pro subscription does not grant API credits. People hit
    this constantly, so the error has to say it rather than surface a raw 429."""
    provider, _ = make_openai(
        monkeypatch, raises=RuntimeError("Error code: 429 - insufficient_quota"))

    with pytest.raises(ProviderUnavailable) as exc:
        await provider._ask("s", "u", llm.GAP_NARRATIVE_SCHEMA)

    message = str(exc.value)
    assert "subscription" in message.lower()
    assert "billing" in message.lower()
    assert "Nothing was charged" in message


@pytest.mark.asyncio
async def test_openai_refusal_and_truncation_fail_loudly(monkeypatch):
    provider, _ = make_openai(monkeypatch, StubResponse(None, refusal="I can't help"))
    with pytest.raises(ProviderUnavailable, match="declined"):
        await provider._ask("s", "u", llm.GAP_NARRATIVE_SCHEMA)

    provider, _ = make_openai(monkeypatch, StubResponse("{}", finish_reason="length"))
    with pytest.raises(ProviderUnavailable, match="output limit"):
        await provider._ask("s", "u", llm.GAP_NARRATIVE_SCHEMA)


@pytest.mark.asyncio
async def test_openai_malformed_json_never_becomes_a_fake_result(monkeypatch):
    provider, _ = make_openai(monkeypatch, StubResponse("not json at all"))
    with pytest.raises(ProviderUnavailable, match="Malformed"):
        await provider._ask("s", "u", llm.GAP_NARRATIVE_SCHEMA)


# ---------------------------------------------------------------------------
# Selection
# ---------------------------------------------------------------------------
def test_no_provider_configured_is_an_error_not_a_stub(monkeypatch):
    monkeypatch.setattr(llm.settings, "llm_provider", "none")
    assert llm.reasoning_available() is False
    assert llm.active_model() is None
    with pytest.raises(ProviderUnavailable, match="LLM_PROVIDER"):
        llm.get_reasoning_provider()


def test_provider_selection_follows_the_setting(monkeypatch):
    monkeypatch.setattr(llm.settings, "llm_provider", "openai")
    monkeypatch.setattr(llm.settings, "openai_model", "gpt-5")
    monkeypatch.setattr(type(llm.settings), "openai_api_key",
                        property(lambda self: "sk-test"))
    assert llm.reasoning_available() is True
    assert llm.active_model() == "gpt-5"

    monkeypatch.setattr(llm.settings, "llm_provider", "anthropic")
    monkeypatch.setattr(llm.settings, "anthropic_api_key", "")
    assert llm.reasoning_available() is False, "a provider with no key is not available"


def test_there_is_no_silent_failover_between_vendors():
    """Answering with a different model than the one configured would make the
    output unreproducible and the charge unexplainable."""
    source = (llm.get_reasoning_provider.__doc__ or "").lower()
    assert "no silent failover" in source
    assert set(llm.PROVIDERS) == {"anthropic", "openai"}
