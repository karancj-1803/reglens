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

## Sign-in

The app opens on a landing page; the workspace needs an account. Users live in the `users` table (scrypt password hashes). Requests carry a signed bearer token, and the API takes the role from the token (the old `X-Role` header is ignored unless `AUTH_REQUIRED=0`, which the tests use).

On first start, with `DEMO_TOOLS=1`, three accounts are created (`officer@reglens.local`, `owner@reglens.local`, `head@reglens.local`) with the password `reglens-demo`, and the sign-in page offers them as one-click buttons. Outside demo mode set `SEED_PASSWORD` in `.env` before the first start, or create accounts with `auth.create_user`. Set `AUTH_SECRET` to keep tokens valid across deployments; otherwise one is generated into `data/.auth_secret`. Five failed sign-ins lock that email for five minutes. Tokens last 12 hours (`AUTH_TOKEN_TTL_H`).

### Whose data is whose

Every circular belongs to the account that uploaded it, and the review queue, dashboard, export and audit log show only that account's circulars. A new account starts empty: the Review page asks for a PDF, then reads it, extracts the obligations, compares them with the policies and control register, writes the summary and shows the findings. The circulars that shipped with the demo (no owner) are visible only to the three seeded demo accounts, and only while `DEMO_TOOLS=1`. Policies and the control register are shared by everyone. Teammates do not share circulars yet.

Demo mode (no network): set `LLM_PRIMARY=cache_only` in `.env`. Responses are replayed from `data/cache/`.

## Demo

`DEMO_SCRIPT.md` is the 3-minute runbook (checklist, exact clicks, fallbacks, judge Q&A, what not to claim).
`python backend/demo_seed.py` loads a pre-reviewed state (simulated decisions, labelled in the audit log).
Demo-only tools such as the hallucination tripwire are controlled by `DEMO_TOOLS` in `.env`.

## Pipeline

PDF -> `ingest.py` (text per page) -> `extract.py` (LLM obligations) -> `verify.py` (quote check and confidence) -> `mapping.py` (embedding top-3 plus LLM, Covered/Partial/Gap) -> `severity.py` and `gaps.py` (rubric plus rules) -> `actions.py` (tasks, owners from the control register only) -> officer review via `PATCH /obligations/{id}` -> hash-chained `audit.py`.

## Embeddings

PyTorch and onnxruntime 1.19+ crash on import on the development VM, so `onnxruntime==1.18.1` is pinned. `embed.py` uses, in order: the local `all-MiniLM-L6-v2` ONNX model, then cached Gemini embeddings, then a local TF-IDF fallback.

To enable the local model, put a clone of `sentence-transformers/all-MiniLM-L6-v2` (or just `tokenizer.json` and `model.onnx`) in `data/models/all-MiniLM-L6-v2/`. `model.onnx` is found at the top level or in the `onnx/` subfolder. It is git-ignored. The local model needs no network, so mapping and the amendment diff work fully offline. The demo findings were mapped earlier with Gemini embeddings and are not re-computed. The amendment-diff matching threshold was checked against both the Gemini and the local embeddings (same result: 71 of 74 clauses paired correctly).

## Limits (be honest in the submission)

- Extraction recall and precision are not measured; there is no golden test set. About ten findings were spot-checked by hand.
- Circular text and policy snippets are sent to Gemini or Groq. Use a private model for confidential policies.
- Two circulars are loaded (RBI, IRDAI). No SEBI document, and no calendar deadlines, so the deadline radar is empty.
- The amendment diff (`diff.py`, Amendments page) is built and unit-tested, but it has only been run on a synthetic amendment made by perturbing real RBI clauses, never on a real amended circular. Its matching was calibrated on that synthetic data: 71 of 74 amended clauses paired correctly and no unrelated clause was falsely matched. Expect some wrong pairings on real documents; every pairing is shown with its exact word diff for the officer to check.
- Not built: cross-regulator conflict detection, regulator monitoring, policy Q&A, DPDP data scanner.

## AI assistance

Code, tests and docs were written with Claude Code. The product itself calls Gemini (Groq as backup) for extraction, mapping, gap analysis, severity, drafting and summaries. All of that output is labelled AI-generated until an officer approves it.
