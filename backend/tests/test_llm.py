import json

import pytest

import config
import llm
from schemas import ExtractionResult

GOOD = json.dumps({"obligations": [{
    "summary": "s", "action": "a", "responsible_function": "IT Security", "deadline": None,
    "clause_id": "4.2", "page": 1, "source_quote": "q", "llm_confidence": 0.9}]})


@pytest.fixture(autouse=True)
def tmp_cache(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "CACHE_DIR", tmp_path)


def test_cache_only_miss_raises(monkeypatch):
    monkeypatch.setattr(config, "LLM_PRIMARY", "cache_only")
    with pytest.raises(llm.CacheMiss):
        llm.complete_json("extract", "sys", "prompt", ExtractionResult)


def test_response_cached_then_replayed_offline(monkeypatch):
    calls = []
    monkeypatch.setitem(llm.PROVIDERS, "gemini", lambda s, p: calls.append(1) or GOOD)
    monkeypatch.setattr(config, "LLM_PRIMARY", "gemini")
    assert len(llm.complete_json("extract", "sys", "p", ExtractionResult).obligations) == 1
    monkeypatch.setattr(config, "LLM_PRIMARY", "cache_only")  # now offline
    assert len(llm.complete_json("extract", "sys", "p", ExtractionResult).obligations) == 1
    assert len(calls) == 1


def test_fallback_provider_used_on_failure(monkeypatch):
    def boom(s, p):
        raise llm.LLMError("rate limited")
    monkeypatch.setitem(llm.PROVIDERS, "gemini", boom)
    monkeypatch.setitem(llm.PROVIDERS, "groq", lambda s, p: GOOD)
    monkeypatch.setattr(config, "LLM_PRIMARY", "gemini")
    monkeypatch.setattr(config, "LLM_FALLBACK", "groq")
    assert llm.complete_json("extract", "sys", "p2", ExtractionResult).obligations


def test_invalid_json_retries_once_with_error(monkeypatch):
    replies = iter(["not json", GOOD])
    prompts = []
    monkeypatch.setitem(llm.PROVIDERS, "gemini", lambda s, p: prompts.append(p) or next(replies))
    monkeypatch.setattr(config, "LLM_PRIMARY", "gemini")
    out = llm.complete_json("extract", "sys", "p3", ExtractionResult)
    assert out.obligations and "invalid" in prompts[1].lower()


def test_invalid_twice_raises(monkeypatch):
    monkeypatch.setitem(llm.PROVIDERS, "gemini", lambda s, p: "nope")
    monkeypatch.setattr(config, "LLM_PRIMARY", "gemini")
    with pytest.raises(llm.LLMError):
        llm.complete_json("extract", "sys", "p4", ExtractionResult)
