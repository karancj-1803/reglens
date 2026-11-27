# RegLens

AI regulatory change and compliance copilot. See `PRD AI Regulatory Change & Compliance Copilot.md` (what) and `IMPLEMENTATION_PLAN.md` (how).

## Setup (Windows, PowerShell)

```powershell
python -m venv .venv
.venv\Scripts\python -m pip install -r backend\requirements.txt
copy .env.example .env            # then add GEMINI_API_KEY and GROQ_API_KEY
cd backend; ..\.venv\Scripts\python seed.py            # policies + control register
..\.venv\Scripts\python -m uvicorn main:app --reload    # API on :8000 (docs at /docs)
```

```powershell
cd frontend; npm install; npm run dev                   # UI on :5173
```

Tests: `cd backend; ..\.venv\Scripts\python -m pytest -q`

Demo mode (no network): set `LLM_PRIMARY=cache_only` in `.env`. Responses are replayed from `data/cache/`.

## Demo

`DEMO_SCRIPT.md` is the 3-minute runbook (checklist, exact clicks, fallbacks, judge Q&A, what not to claim).
`python backend/demo_seed.py` loads a pre-reviewed state (simulated decisions, labelled in the audit log).
Demo-only tools such as the hallucination tripwire are controlled by `DEMO_TOOLS` in `.env`.

## Pipeline

PDF -> `ingest.py` (text per page) -> `extract.py` (LLM obligations) -> `verify.py` (quote check and confidence) -> `mapping.py` (embedding top-3 plus LLM, Covered/Partial/Gap) -> `severity.py` and `gaps.py` (rubric plus rules) -> `actions.py` (tasks, owners from the control register only) -> officer review via `PATCH /obligations/{id}` -> hash-chained `audit.py`.

## Embeddings

PyTorch and onnxruntime 1.19+ crash on import on the development VM, so `onnxruntime==1.18.1` is pinned. `embed.py` uses, in order: a local MiniLM ONNX model if `data/models/all-MiniLM-L6-v2/{model.onnx,tokenizer.json}` exist, then cached Gemini embeddings, then a local TF-IDF fallback. The demo data was analysed with Gemini embeddings.

## Limits (be honest in the submission)

- Extraction recall and precision are not measured; there is no golden test set. About ten findings were spot-checked by hand.
- Circular text and policy snippets are sent to Gemini or Groq. Use a private model for confidential policies.
- Two circulars are loaded (RBI, IRDAI). No SEBI document, and no calendar deadlines, so the deadline radar is empty.
- The amendment diff (`diff.py`, Amendments page) is built and unit-tested, but it has only been run on a synthetic amendment made by perturbing real RBI clauses, never on a real amended circular. Its matching was calibrated on that synthetic data: 71 of 74 amended clauses paired correctly and no unrelated clause was falsely matched. Expect some wrong pairings on real documents; every pairing is shown with its exact word diff for the officer to check.
- Not built: cross-regulator conflict detection, regulator monitoring, policy Q&A, DPDP data scanner.

## AI assistance

Code, tests and docs were written with Claude Code. The product itself calls Gemini (Groq as backup) for extraction, mapping, gap analysis, severity, drafting and summaries. All of that output is labelled AI-generated until an officer approves it.
