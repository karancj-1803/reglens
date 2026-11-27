"""Single switchable LLM wrapper: Gemini -> Groq, with a provider-agnostic disk cache.

The cache key is sha256(task, system, prompt) and deliberately excludes the provider,
so a response cached from Gemini is replayed even when Groq (or no network) is used.
Set LLM_PRIMARY=cache_only for the offline demo: a cache miss then raises CacheMiss.
"""
import hashlib
import json
import time
from pathlib import Path
from typing import TypeVar

import httpx
from pydantic import BaseModel, ValidationError

import config

T = TypeVar("T", bound=BaseModel)


class CacheMiss(RuntimeError):
    pass


class LLMError(RuntimeError):
    pass


def cache_key(task: str, system: str, prompt: str) -> str:
    return hashlib.sha256(json.dumps([task, system, prompt]).encode()).hexdigest()


def _cache_path(key: str) -> Path:
    return config.CACHE_DIR / f"{key}.json"


def _call_gemini(system: str, prompt: str) -> str:
    if not config.GEMINI_API_KEY:
        raise LLMError("GEMINI_API_KEY not set")
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{config.GEMINI_MODEL}:generateContent"
    body = {
        "systemInstruction": {"parts": [{"text": system}]},
        "contents": [{"role": "user", "parts": [{"text": prompt}]}],
        "generationConfig": {"temperature": 0, "responseMimeType": "application/json"},
    }
    r = httpx.post(url, json=body, headers={"x-goog-api-key": config.GEMINI_API_KEY},
                   timeout=config.LLM_TIMEOUT_S)
    r.raise_for_status()
    return r.json()["candidates"][0]["content"]["parts"][0]["text"]


def _call_groq(system: str, prompt: str) -> str:
    if not config.GROQ_API_KEY:
        raise LLMError("GROQ_API_KEY not set")
    body = {
        "model": config.GROQ_MODEL,
        "temperature": 0,
        "response_format": {"type": "json_object"},
        "messages": [{"role": "system", "content": system}, {"role": "user", "content": prompt}],
    }
    r = httpx.post("https://api.groq.com/openai/v1/chat/completions", json=body,
                   headers={"Authorization": f"Bearer {config.GROQ_API_KEY}"},
                   timeout=config.LLM_TIMEOUT_S)
    r.raise_for_status()
    return r.json()["choices"][0]["message"]["content"]


PROVIDERS = {"gemini": _call_gemini, "groq": _call_groq}


def _raw(task: str, system: str, prompt: str, use_cache: bool = True) -> str:
    key = cache_key(task, system, prompt)
    path = _cache_path(key)
    if use_cache and path.exists():
        return json.loads(path.read_text(encoding="utf-8"))["response"]
    if config.LLM_PRIMARY == "cache_only":
        raise CacheMiss(f"No cached response for task '{task}' ({key[:10]}) in cache_only mode")

    errors = []
    for name in (config.LLM_PRIMARY, config.LLM_FALLBACK):
        fn = PROVIDERS.get(name)
        if not fn:
            continue
        try:
            for attempt in range(3):  # free tiers rate-limit with 429: wait and retry before falling back
                try:
                    text = fn(system, prompt)
                    break
                except httpx.HTTPStatusError as e:
                    if e.response.status_code != 429 or attempt == 2:
                        raise
                    time.sleep(float(e.response.headers.get("retry-after", 8 * (attempt + 1))))
            path.write_text(json.dumps({"task": task, "provider": name, "response": text}),
                            encoding="utf-8")
            return text
        except (httpx.HTTPError, LLMError, KeyError, IndexError) as e:
            errors.append(f"{name}: {e}")
    raise LLMError("All providers failed: " + "; ".join(errors))


def complete_json(task: str, system: str, prompt: str, schema: type[T]) -> T:
    """Validated JSON completion. One retry that feeds the validation error back (PRD Task 1)."""
    text = _raw(task, system, prompt)
    try:
        return schema.model_validate_json(text)
    except (ValidationError, ValueError) as first:
        retry_prompt = (f"{prompt}\n\nYour previous reply was invalid: {first}\n"
                        f"Reply again with ONLY valid JSON matching the schema.")
        text = _raw(task + ":retry", system, retry_prompt)
        try:
            return schema.model_validate_json(text)
        except (ValidationError, ValueError) as second:
            raise LLMError(f"Invalid JSON after retry: {second}") from second
