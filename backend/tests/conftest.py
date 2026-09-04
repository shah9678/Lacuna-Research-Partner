"""Test isolation.

The suite was reading the developer's real `backend/.env`, so whether a test
passed depended on which provider happened to be configured locally — and one
test made a live OpenAI call and failed on a quota error. Tests must never
reach a paid API, and their result must not change because someone edited an
env file.

This fixture is `autouse`, so every test runs against a known-empty provider
configuration. A test that wants a provider opts in explicitly by patching
`llm.settings` itself, as `test_providers_llm.py` does.
"""
from __future__ import annotations

import pytest

from app.config import get_settings


@pytest.fixture(autouse=True)
def isolate_provider_config(monkeypatch):
    settings = get_settings()

    # No reasoning provider unless a test asks for one.
    monkeypatch.setattr(settings, "llm_provider", "none", raising=False)
    monkeypatch.setattr(settings, "anthropic_api_key", "", raising=False)
    monkeypatch.setattr(settings, "openai_api_key_raw", "", raising=False)
    monkeypatch.setattr(settings, "chatgpt_api_key", "", raising=False)

    # Lexical embeddings: the dense path costs money and needs the network.
    monkeypatch.setattr(settings, "embedding_provider", "tfidf", raising=False)
    monkeypatch.setattr(settings, "voyage_api_key", "", raising=False)

    yield


@pytest.fixture(autouse=True)
def no_live_http(monkeypatch, request):
    """Belt and braces: fail loudly if a unit test opens a real connection.

    Marked tests can opt out with `@pytest.mark.allow_network`; nothing in the
    suite does today, and that is the point — a test that starts calling out
    should have to say so.
    """
    if request.node.get_closest_marker("allow_network"):
        return

    import httpx

    real = httpx.AsyncClient.send

    async def guard(self, *args, **kwargs):
        raise AssertionError(
            "A test attempted a live HTTP request. Stub the transport, or mark "
            "the test with @pytest.mark.allow_network if it genuinely needs one."
        )

    monkeypatch.setattr(httpx.AsyncClient, "send", guard)
    yield
    monkeypatch.setattr(httpx.AsyncClient, "send", real)
