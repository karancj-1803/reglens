# RegLens: Implementation Plan

Companion to `PRD AI Regulatory Change & Compliance Copilot.md`. The PRD defines *what*; this defines *how, in what order, and what extra we add to win*.

## 0. Guiding decisions

1. **Trust is the product.** Every AI output carries a citation, a confidence score and a human gate. Anything that weakens that is cut.
2. **Vertical slice first.** By hour 5 one circular must flow end to end (upload -> extract -> map -> gap -> action -> review -> audit), however ugly. Then widen.
3. **Cache-first, demo-safe.** All LLM calls are keyed by input hash. The demo runs from cache with Wi-Fi off.
4. **FR1-FR8 are a hard gate.** No stand-out feature starts until they pass end to end.
5. **Deterministic where possible.** Quote verification, severity rules, owner validation and deadline parsing are code, not LLM.

## 1. Problems solved (traceability)

| Problem (PRD §2) | Mechanism | Where |
| --- | --- | --- |
| Manual PDF reading | Section-wise LLM extraction into Pydantic schema | `extract.py` |
| No rule -> control link | Embedding top-3 + LLM confirm/none | `mapping.py` |
| Email/Excel chasing | Generated actions with owner + due date, status states | `actions.py`, Tasks view |
| Unverifiable interpretation | Verbatim quote check, page highlight, audit log | `verify.py`, Review screen |
| Hallucination risk | 3-signal confidence, red badge <0.6, mandatory sign-off | `verify.py`, Review |

## 2. Stand-out MVPs (beyond the PRD)

Chosen for demo impact per hour of effort and because each deepens the "trust" story. Ranked; build in this order and stop when time runs out.

| # | MVP | What it does | Why it wins | Effort |
| --- | --- | --- | --- | --- |
| S1 | **Hallucination Tripwire demo** | A "inject fake clause" button feeds a fabricated quote through verification; it is caught, scored <0.6, red-flagged and routed first | Live proof of the core claim; judges remember it | 1 h |
| S2 | **Circular Diff / Amendment Impact** | Upload a revised circular; show which obligations are new, changed, withdrawn vs. the prior version, and which already-approved actions are invalidated | Real compliance pain (amendments) that chatbots ignore; reuses extraction + embeddings | 2.5 h |
| S3 | **Cross-regulator Conflict & Overlap Detector** | Cluster obligations from RBI/SEBI/IRDAI/DPDP that hit the same control; flag duplicates (one fix satisfies many) and conflicts (e.g. differing retention periods) | Shows insight no manual process gives; uses existing embeddings | 2 h |
| S4 | **Deadline Radar / Impact Score** | Per-obligation priority = severity x deadline proximity x coverage gap; timeline view and "due in N days" chips | Makes dashboard actionable for Head of Compliance | 1.5 h |
| S5 | **Evidence Pack export (PDF)** | One-click auditor pack per circular: summary, obligations with quotes + page, mapping, approvals, audit trail, hash of the source PDF | Concrete answer to "prove it to an auditor" | 1.5 h |
| S6 | **Grounded Policy Q&A (FR12)** | Employee question answered only from approved policies, with citations; refuses otherwise | Already in PRD as bonus; cheap once embeddings exist | 1.5 h |
| S7 | **DPDP data scanner (FR13)** | Column-name + sample-value regex scan of a mock DB flags Aadhaar, PAN, phone, email, mapped to DPDP obligations | Visual, tangible, India-specific | 1.5 h |

**Recommended stand-out set:** S1 + S2 + S3 + S4 (+ S5 if time). S6/S7 are the PRD bonuses; take them only if the others are done. Skip FR14 (website monitoring).

**Quality additions inside the core (cheap, high signal):**
- "Why this confidence?" breakdown (3 signal bars) on each finding.
- Hash-chained audit log (each row stores hash of previous row) to make "immutable" verifiable; "Verify chain" button.
- Keyboard-driven review queue (A/E/R, J/K) so the officer demo is fast.

## 3. Architecture (per PRD §9, with additions)

```
frontend (React+Vite+Tailwind+Recharts)  --REST-->  backend (FastAPI)
backend: SQLite/SQLAlchemy | PyMuPDF | sentence-transformers | llm.py (Gemini -> Groq -> Ollama, disk cache)
```

Repo layout:

```
/backend
  main.py            routes
  config.py          env + provider switch
  llm.py             provider wrapper, retry, JSON mode, hash cache
  models.py          SQLAlchemy tables (PRD §8) + extras below
  schemas.py         Pydantic request/response + LLM output schemas
  ingest.py          PyMuPDF -> pages table, section chunker
  extract.py         Task 1
  verify.py          quote match + confidence
  embed.py           MiniLM, cached vectors
  mapping.py         Task 2
  gaps.py            Task 3 + severity rules
  actions.py         Task 4 + owner validation
  summary.py         FR10 change summary
  audit.py           append-only, hash-chained writer
  diff.py            S2
  conflicts.py       S3
  priority.py        S4
  evidence.py        S5
  seed.py            load circulars/policies/controls, warm cache
  tests/
/frontend/src/pages  Dashboard, Circulars, Review, Tasks, AuditLog, Insights(S2/S3), Assistant(S6)
/data  circulars/  policies/  control_register.xlsx  cache/
```

Extra tables beyond PRD: `pages(circular_id, page_no, text)`, `circular_versions(circular_id, supersedes_id)`, `obligation_links(a_id, b_id, kind: duplicate|conflict, score)`, `audit_log.prev_hash, hash`.

Key technical choices:
- **Quote verification:** exact substring -> 1.0; after whitespace/unicode/hyphenation normalisation -> 0.5; else fuzzy (rapidfuzz partial ratio >= 90) flagged 0.25; else 0. Search the cited page first, then neighbours, then whole document.
- **Highlighting:** PyMuPDF `search_for` returns rects; backend renders the page to PNG with highlight overlay (simpler and more reliable than a client-side PDF text layer).
- **Chunking:** by detected headings / numbered clauses, 2-4 pages, with one-page overlap; dedupe obligations by (clause_id, quote hash).
- **Deadline parsing:** LLM extracts text; `dateparser` normalises; relative deadlines ("within 6 hours of detection") kept as text with a `deadline_kind` field.
- **Owner/policy validation:** LLM output compared against register; unmatched -> re-prompt once, then "Unassigned" and flagged.
- **Severity:** rule floor (no control -> High; deadline <30 days -> raise one level) combined with LLM label via max().
- **Audit:** single `audit.write()` used by all mutations; app-level guard blocks UPDATE/DELETE.
- **Roles:** `X-Role` header switcher (Officer / Control Owner / Head of Compliance) gating PATCH vs read-only.

## 4. Phases

Hours are build hours; adjust to team size. Each phase ends with a gate.

### Phase 0: Foundations (0-1.5 h)
- Repo, venv, `requirements.txt`, Vite+Tailwind scaffold, `.env.example`, `.gitignore` (keys).
- SQLAlchemy models + `create_all`; Pydantic schemas.
- `llm.py`: provider interface, JSON mode, retry-with-error, SHA256 cache on disk, `FAKE` provider reading fixtures for tests.
- **Data (parallel):** pick 3-5 text-based PDFs (RBI, SEBI, IRDAI, DPDP), check selectable text; draft 6-8 policies; build 15-20 control register with deliberate partial matches and 4-6 true gaps; pick one circular with a real amendment/successor for S2.
- **Gate:** `GET /health` ok, one LLM call cached and replayed offline.

### Phase 1: Vertical slice (1.5-5 h) -> FR1-FR3
- `ingest.py` + `POST /circulars` (pages stored).
- `extract.py` with golden-sample prompt; `verify.py` + confidence; unit tests with a fabricated quote.
- Hand-check 10 obligations against the PDF; tune prompt.
- **Gate:** 25+ obligations across circulars, all with clause/page/quote, fake quote scores <0.6.

### Phase 2: Map, gap, action (5-8 h) -> FR4-FR6
- `embed.py`, `mapping.py` (top-3 + LLM pick/none), `gaps.py` + severity rules, `actions.py` + owner validation.
- `POST /circulars/{id}/process` as an idempotent, resumable pipeline with per-stage status.
- **Gate:** every obligation has a coverage + severity; every gap has an action with a register owner.

### Phase 3: Human gate + UI (parallel from hour 3; done by 9 h) -> FR7-FR9
- `audit.py` hash chain, `PATCH /obligations/{id}`, `GET /audit`, `GET /dashboard`.
- Frontend order: **Review (hero)** -> Circulars -> Audit log -> Dashboard -> Tasks.
- Review screen: queue sorted low confidence first; left finding card with confidence breakdown; right highlighted PDF page; Approve/Edit/Reject (+ keyboard).
- **Gate (FR1-FR8 freeze check):** run full flow twice from a clean DB; every action writes an audit row; chain verifies.

### Phase 4: Stand-out MVPs (9-14 h, only after gate)
Order: S1 -> S4 -> S2 -> S3 -> S5 -> (S6, S7 optional). Each is an isolated module + one UI panel behind a feature flag, so a half-finished one never breaks the demo.
- S1: `POST /debug/inject-fake` creates a fabricated obligation; UI button on Review.
- S4: `priority.py` score; dashboard timeline + chips.
- S2: version linking; embed + match obligations across versions; classify New / Changed / Withdrawn / Unchanged (LLM only for Changed); mark dependent approved actions "Needs re-review" with audit rows.
- S3: cosine clustering across obligations + same-control grouping; LLM labels duplicate vs conflict with both quotes shown; Insights page.
- S5: PDF via ReportLab with source-PDF SHA256 and audit-chain head hash.

### Phase 5: Harden and ship (final 2.5 h)
- Warm cache for all demo inputs; run with network disabled; seed demo state (some approved, one edited, one rejected).
- Tests: verify.py, severity rules, owner validation, audit chain, PATCH flow, pipeline replay from cache. Target 80% on backend logic.
- Empty/error/loading states; rate-limit banner with fallback-provider indicator.
- README (setup, architecture, AI-assistance disclosure), screenshots, 3-minute script, backup video.
- **Code freeze** in the final hour.

## 5. Demo script (extends PRD §12, ~3 minutes)

1. Pain (15 s)
2. Upload, obligations stream in (20 s)
3. Proof: highlighted clause + confidence breakdown (25 s)
4. **Tripwire: inject fake clause, watch it caught (20 s)**
5. Map + gap + drafted action (30 s)
6. Officer approves/edits/rejects with keyboard (25 s)
7. **Upload amended circular: diff shows invalidated approvals (25 s)**
8. **Conflict/overlap insight (10 s)**
9. Dashboard radar + audit chain verify + evidence pack (10 s)

## 6. Testing strategy

- **Unit:** quote normalisation edge cases (hyphenation, ligatures, curly quotes), confidence formula, severity rules, owner validation, audit chain tamper detection, deadline parser.
- **Golden set:** 10 hand-labelled obligations; extraction recall/precision reported in README as an honest metric.
- **Integration:** pipeline from FAKE provider fixtures; PATCH -> audit row assertions.
- **E2E:** scripted demo path against cached data (Playwright or chrome-devtools MCP).
- **Offline test:** run the demo with network off at every checkpoint.

## 7. Risks (additions to PRD §13)

| Risk | Mitigation |
| --- | --- |
| S2/S3 consume time needed for polish | Feature flags; strict time-box; drop S3 first |
| PyMuPDF quote search misses across line breaks | Normalised search + fallback to page-level highlight with banner |
| MiniLM weak on legal text | Fixed top-3 + LLM confirm; tune with golden set |
| Embedding model download on demo machine | Pre-download, document the cache dir |
| Windows quirks (torch install, paths) | Pin CPU torch wheel; use `pathlib`; test setup on a clean venv |
| Reading-order issues in two-column PDFs | PyMuPDF `sort=True`; prefer single-column circulars |

## 8. Definition of done

PRD §13 checklist, plus: tripwire demo works; amended-circular diff works on one pair; audit chain verifies; evidence pack downloads; demo passes with network disabled.

## 9. Confirmed constraints (from you)

- **Team:** solo. **LLM:** Gemini (main) + Groq (backup) keys available. **No Ollama fallback**, so the disk cache and a pre-warmed demo state are the only offline protection. That makes caching non-negotiable.

## 10. Solo scope (replaces the stand-out recommendation above)

One person means ~12 h of serial work, so the build order is strict and cuts are decided now:

| Tier | Scope | Rule |
| --- | --- | --- |
| Must | FR1-FR8 + hash-chained audit + confidence breakdown | Done by hour ~9 |
| Stand-out | **S1 Tripwire** (1 h), **S4 Deadline radar** (1.5 h), **S2 Amendment diff** (2.5 h) | Only after FR1-FR8 gate; S2 only if hour <= 11 |
| Should (cut to minimum) | FR9 dashboard (3 charts max), FR10 summary, FR11 CSV export | Simple tables over polish |
| Cut | S3 conflict detector, S5 PDF evidence pack (use CSV), S6, S7, FR14 | Mention as roadmap |

Solo adjustments:
- Frontend: Review screen, Circulars, Audit log, Dashboard only. Plain Tailwind tables, no animation. Skip the Tasks and Insights pages; show actions inside Review.
- Highlight rendering is backend PNG (no PDF viewer library).
- Write the FAKE-provider fixtures and golden-set check early; they double as your regression test so you are not manually re-checking each run.
- Alternate backend and frontend in 2 h blocks to keep the vertical slice alive; do not finish the backend "perfectly" first.
- Pre-warm the cache for every demo circular, and record the backup video at hour 10.

## 11. Circular shortlist (needs your 10-minute verification)

I found these through search. I have **not** downloaded them or checked page counts or whether the text is selectable (the PRD says to do this yourself). Prefer short documents with numbered clauses; use excerpts of long ones so extraction stays inside free-tier limits.

| # | Regulator | Document | Why it fits | Caveat |
| --- | --- | --- | --- | --- |
| 1 | RBI | [IT Governance, Risk, Controls and Assurance Practices Directions, 2023](https://www.rbi.org.in/Scripts/BS_ViewMasDirections.aspx?id=12562) (effective 1 Apr 2024) | Numbered clauses, clear board/IT committee/IS-audit obligations, maps well to a policy handbook | Longish; process 2-3 chapters |
| 2 | SEBI | [CSCRF circular SEBI/HO/ITD-1/ITD_CSC_EXT/P/CIR/2024/113](https://www.sebi.gov.in/sebi_data/attachdocs/aug-2024/1724326790365.pdf) (20 Aug 2024) | Core cyber framework with CISO, VAPT, incident duties | 205 pages: use selected sections only |
| 3 | SEBI | Later CSCRF amendment/clarification circulars (Dec 2024, Mar/Apr/Jun/Aug 2025; listed on the SEBI circulars page and in the [FAQ PDF](https://www.sebi.gov.in/sebi_data/faqfiles/jun-2025/1749647139924.pdf)) | Short, numbered, and they amend #2, so they are your **S2 amendment-diff pair** | Pick one; confirm exact URL on sebi.gov.in |
| 4 | IRDAI | [Information and Cyber Security Guidelines, 2023](https://irdai.gov.in/documents/37343/366029/IRDAI+CS+Guidelines+2023.pdf/81730785-1f51-977b-5a92-d9cfd7eb2cd6?version=1.0&t=1682401978542&download=true) | Governance, risk assessment, policy duties for insurers | 175 pages: use selected sections; confirm 2023 vs 2017 version status |
| 5 | IRDAI | Dec 2020 circular amending VAPT schedule (six-monthly tests, annual external audit) | Very short, concrete deadlines, good clean obligations | Find the PDF on irdai.gov.in; I did not get a direct link |
| 6 | MeitY | [DPDP Rules 2025](https://www.meity.gov.in/documents/act-and-policies/digital-personal-data-protection-rules-2025-gDOxUjMtQWa?pageTitle=Digital-Personal-Data-Protection-Rules-2025) (notified 13/14 Nov 2025) | Numbered rules; phased dates (14 Nov 2026, 14 May 2027) give real deadlines for the radar | Dates differ across sources; verify on the official page |

**Suggested demo set (5 docs, solo-friendly):** #1 RBI excerpt, #2+#3 SEBI CSCRF (original excerpt + one amendment for S2), #5 IRDAI VAPT circular, #6 DPDP Rules. This spans four regulators and gives the amendment pair. Sources: sebi.gov.in, rbi.org.in, irdai.gov.in, meity.gov.in.

The policy handbook and control register should be written to match this set (information security, incident response, VAPT/audit, data privacy/DPDP, vendor/outsourcing, BCP/DR), with 4-6 obligations deliberately left uncovered.

## 12. Next actions

1. You: download the 5 PDFs and confirm text is selectable (copy a paragraph out of each).
2. Me (on your go): scaffold the repo, `llm.py` with Gemini/Groq switch + cache, models, and the sample policy handbook and control register.
