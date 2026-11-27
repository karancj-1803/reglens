"""Text similarity for mapping obligations to controls (PRD Task 2, candidate retrieval).

Backend "gemini": Gemini embeddings, cached per text on disk so reruns and the offline demo
need no network. Any failure, a missing key, or LLM_PRIMARY=cache_only with uncached text falls
back to a local TF-IDF model, so mapping never breaks. similarity() reports which backend ran.
"""
import hashlib
import json
import math
import re
import time
from collections import Counter

import httpx
import numpy as np

import config

_STOP = set("a an and are as at be by for from in is it its of on or shall should that the their "
            "this to with which will must may any all such been has have not than also into per".split())


def _cache_path():
    return config.CACHE_DIR / "embeddings.json"


def _load_cache() -> dict[str, list[float]]:
    p = _cache_path()
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else {}


def _key(text: str) -> str:
    return hashlib.sha256(f"{config.EMBED_MODEL}\n{text}".encode()).hexdigest()


def _gemini_embed(texts: list[str]) -> list[list[float]]:
    if not config.GEMINI_API_KEY:
        raise RuntimeError("GEMINI_API_KEY not set")
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{config.EMBED_MODEL}:batchEmbedContents"
    out: list[list[float]] = []
    for i in range(0, len(texts), 50):
        body = {"requests": [{"model": f"models/{config.EMBED_MODEL}", "taskType": "SEMANTIC_SIMILARITY",
                              "content": {"parts": [{"text": t[:6000]}]}} for t in texts[i:i + 50]]}
        for attempt in range(4):  # free tier rate-limits with 429: back off and retry
            r = httpx.post(url, json=body, headers={"x-goog-api-key": config.GEMINI_API_KEY},
                           timeout=config.LLM_TIMEOUT_S)
            if r.status_code != 429 or attempt == 3:
                break
            time.sleep(float(r.headers.get("retry-after", 10 * (attempt + 1))))
        r.raise_for_status()
        out += [e["values"] for e in r.json()["embeddings"]]
    return out


def _unit(rows: list[list[float]]) -> np.ndarray:
    m = np.asarray(rows, dtype=float)
    return m / np.clip(np.linalg.norm(m, axis=1, keepdims=True), 1e-12, None)


def _tfidf_similarity(queries: list[str], docs: list[str]) -> np.ndarray:
    tok = lambda t: [w for w in re.findall(r"[a-z0-9]+", t.lower()) if w not in _STOP and len(w) > 1]
    corpus = [tok(t) for t in queries + docs]
    df = Counter(w for toks in corpus for w in set(toks))
    n = len(corpus)
    vocab = {w: i for i, w in enumerate(sorted(df))}
    mat = np.zeros((n, len(vocab)))
    for r, toks in enumerate(corpus):
        for w, c in Counter(toks).items():
            mat[r, vocab[w]] = (1 + math.log(c)) * (math.log((1 + n) / (1 + df[w])) + 1)
    mat = mat / np.clip(np.linalg.norm(mat, axis=1, keepdims=True), 1e-12, None)
    return mat[:len(queries)] @ mat[len(queries):].T


_onnx = None  # (session, tokenizer) loaded once


def _model_file():
    """model.onnx at the top of the model folder, or in its onnx/ subfolder (a full Hugging Face clone
    of sentence-transformers/all-MiniLM-L6-v2 keeps it there)."""
    for p in (config.MODEL_DIR / "model.onnx", config.MODEL_DIR / "onnx" / "model.onnx"):
        if p.is_file():
            return p
    return None


def onnx_available() -> bool:
    return _model_file() is not None and (config.MODEL_DIR / "tokenizer.json").is_file()


def _onnx_embed(texts: list[str]) -> np.ndarray:
    """all-MiniLM-L6-v2 sentence embeddings: mean-pooled token states, L2-normalised."""
    global _onnx
    if _onnx is None:
        # Imported lazily: onnxruntime crashes the whole process on import if the wrong version is installed.
        import onnxruntime as ort
        from tokenizers import Tokenizer
        tok = Tokenizer.from_file(str(config.MODEL_DIR / "tokenizer.json"))
        tok.enable_truncation(max_length=256)
        tok.enable_padding()
        _onnx = (ort.InferenceSession(str(_model_file()), providers=["CPUExecutionProvider"]), tok)
    session, tok = _onnx
    wanted = {i.name for i in session.get_inputs()}
    out = []
    for i in range(0, len(texts), 32):
        enc = tok.encode_batch(texts[i:i + 32])
        feed = {"input_ids": np.array([e.ids for e in enc], dtype=np.int64),
                "attention_mask": np.array([e.attention_mask for e in enc], dtype=np.int64),
                "token_type_ids": np.array([e.type_ids for e in enc], dtype=np.int64)}
        hidden = session.run(None, {k: v for k, v in feed.items() if k in wanted})[0]
        mask = feed["attention_mask"][..., None].astype(float)
        out.append((hidden * mask).sum(axis=1) / np.clip(mask.sum(axis=1), 1e-9, None))
    return _unit(np.vstack(out).tolist())


def similarity(queries: list[str], docs: list[str]) -> tuple[np.ndarray, str]:
    """Cosine similarity matrix (len(queries) x len(docs)) and the backend name used."""
    if config.EMBED_BACKEND in ("auto", "onnx") and onnx_available():
        try:
            return _onnx_embed(queries) @ _onnx_embed(docs).T, "onnx"
        except Exception:  # a broken model file must not break the pipeline
            pass
    if config.EMBED_BACKEND in ("auto", "gemini"):
        cache = _load_cache()
        unique = list(dict.fromkeys(queries + docs))
        missing = [t for t in unique if _key(t) not in cache]
        try:
            if missing:
                if config.LLM_PRIMARY == "cache_only":
                    raise RuntimeError("offline: embeddings not cached")
                for t, v in zip(missing, _gemini_embed(missing)):
                    cache[_key(t)] = v
                _cache_path().write_text(json.dumps(cache), encoding="utf-8")
            q = _unit([cache[_key(t)] for t in queries])
            d = _unit([cache[_key(t)] for t in docs])
            return q @ d.T, "gemini"
        except (httpx.HTTPError, RuntimeError, KeyError):
            pass  # fall through to the local model
    return _tfidf_similarity(queries, docs), "tfidf"
