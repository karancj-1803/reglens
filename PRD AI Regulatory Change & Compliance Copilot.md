# PRD: AI Regulatory Change & Compliance Copilot

## 1. Overview

The Compliance Copilot turns a new regulatory circular into a cited, reviewed action plan in minutes instead of days. It reads the circular, extracts every obligation with its exact clause, maps each one to the company's own policies and controls, flags gaps with severity, drafts the fix for the responsible owner, and sends every finding to a compliance officer for sign-off.

**One-line pitch:** an AI analyst that never forgets a clause, never acts without a citation, and never decides without a human.

**Hackathon track:** Track 1, AI Regulatory Change & Compliance Copilot (HackPro). Build window: 12 hours. Budget: zero rupees, free tools only.

**Design principle:** AI proposes, the human decides. Every finding carries a source clause, a confidence score and an audit trail. This is what separates a credible compliance product from a chatbot demo.

## 2. The problem, explained

Regulated companies drown in change: every new circular can create obligations that someone must find, interpret, assign and prove. Banks, NBFCs, insurers and brokers receive a steady stream of circulars, master directions and rules from RBI, SEBI and IRDAI, plus obligations under India's Digital Personal Data Protection (DPDP) Act, 2023.

**How it works today.** A compliance team reads each PDF by hand, decides which policies, processes and systems are affected, then chases owners by email and tracks progress in spreadsheets. Nothing connects the new rule to the control that should satisfy it.

**Why that fails.** Missed or late changes lead to penalties, audit findings and reputational damage. The failure is rarely a lack of effort. It is volume, ambiguity and weak traceability.

| Pain today | What goes wrong | What the Copilot changes |
| --- | --- | --- |
| Manual reading of long PDFs | Obligations are missed or misread | Extracts every obligation with who, what and by when |
| No link from rule to control | Nobody knows which policy is affected | Maps each obligation to policies and controls |
| Email and Excel follow-up | Owners miss deadlines | Generates tasks with owners and tracks status |
| Unclear source of an interpretation | Auditors cannot verify decisions | Cites the exact clause and keeps an audit trail |
| AI hallucination risk | A wrong reading becomes a compliance breach | Confidence scores plus mandatory officer sign-off |
|  |  |  |

**Why AI fits, and where it must be careful.** Turning unstructured legal text into structured obligations is exactly what LLMs do well. But a made-up obligation in a regulated setting is worse than none. So the problem statement explicitly demands clause-level citations, confidence scores, and human sign-off on every interpretation. Those three are not extras. They are the product.

## 3. Goals, non-goals and success criteria

The goal is a working, demo-ready slice of the full vision that covers all four minimum-scope items and looks credible to a compliance expert.

**Goals**

- Ingest 3 to 5 circulars and extract obligations, each tied to its source clause.
- Map obligations to a mock policy handbook and control register, and flag gaps with severity.
- Draft action items and policy updates for the responsible owners.
- Let a compliance officer approve, edit or reject every finding, with an audit trail.

**Non-goals (say these out loud to judges)**

- No real-time crawling of regulator websites (bonus only).
- No real login, SSO or multi-tenant setup. A role switcher is enough.
- No integration with real ticketing or GRC systems.
- No legal advice. The tool supports a human officer and never replaces one.

**Success criteria**

| Measure | Target |
| --- | --- |
| Circulars ingested | 3 to 5 real public PDFs |
| Obligations extracted | 25 or more, 100% with clause ID, page and verbatim quote |
| Citation check | Every quote found in the source text, or flagged low confidence |
| Controls in register | 15 to 20, each with owner and linked policy |
| Gap analysis | Every obligation labelled Covered, Partial or Gap with severity |
| Review loop | Approve, edit and reject all work, each writes an audit row |
| Demo | Runs end to end in under 3 minutes, with no live API dependency |

## 4. Users and personas

Three roles use the product, and the compliance officer is the one the demo is built around.

| Persona | Job to be done | What they see in the product |
| --- | --- | --- |
| Compliance Officer (primary) | Decide whether each AI interpretation is correct, then approve, edit or reject it | Review queue, source clause beside the finding, confidence score, audit log |
| Control Owner (e.g. IT security, operations, legal) | Know exactly what to change and by when | Assigned tasks, drafted policy update, deadline |
| Head of Compliance or Auditor | Prove the company is on top of changes | Dashboard of open obligations by status, severity and deadline, plus the full audit trail |

## 5. The solution and workflow

The solution is a six-stage pipeline with a human gate at the end: ingest, extract, map, analyse gaps, draft actions, then officer review. Each stage writes to the database, so the officer can open any finding and see exactly where it came from.

&#91;embedded content: pipeline · 6 AI stages, 1 human gate\]

Every stage is AI-proposed. Only the officer's decision makes a finding final, and each decision is logged.

1. **Ingest.** Upload a circular PDF. The system extracts text page by page and keeps page numbers.
2. **Extract obligations.** The LLM returns structured obligations: action, responsible function, deadline, clause ID, page and a verbatim quote.
3. **Map.** Each obligation is matched to the closest policy sections and controls using local embeddings, then an LLM confirms or rejects the match.
4. **Gap analysis.** Each obligation is labelled Covered, Partial or Gap, with a severity and a short reason.
5. **Draft actions.** For every gap, the system writes a task for the control owner and a draft policy update.
6. **Officer review.** The compliance officer approves, edits or rejects each finding. Every decision is written to an immutable audit log.

**What makes it stand out**

- **Clause-level proof:** the quoted text is checked against the source PDF, so a hallucinated clause is caught automatically.
- **Honest confidence:** low-confidence findings are visibly flagged and routed first to the officer.
- **Human in the loop by design:** nothing becomes final without sign-off.
- **Works offline for the demo:** results are cached, so a flaky network cannot break the presentation.

## 6. Functional requirements

FR1 to FR8 are the must-haves and map one to one onto the four minimum-scope items in the problem statement. Build these first and do not start the rest until they all work.

| ID | Requirement | Priority | Acceptance test |
| --- | --- | --- | --- |
| FR1 | Upload or load 3 to 5 circular PDFs and parse text with page numbers | Must | Each PDF shows page count and parsed text |
| FR2 | Extract obligations: action, responsible function, deadline, clause ID, page, verbatim quote | Must | 25 or more obligations, none without a clause citation |
| FR3 | Verify each quote exists in the source text and compute a confidence score | Must | A fake quote is flagged and gets low confidence |
| FR4 | Map each obligation to policy sections and controls | Must | Each obligation shows its top matches with a similarity score |
| FR5 | Gap analysis: Covered, Partial or Gap, plus severity and reason | Must | Every obligation has a status and severity |
| FR6 | Draft action item and policy update text for each gap, assigned to the control owner | Must | Each gap has a task, an owner and a draft |
| FR7 | Officer review screen: approve, edit or reject each finding | Must | The three actions change the finding status |
| FR8 | Audit trail: who, what, when, before and after value | Must | Every FR7 action creates a log row |
| FR9 | Compliance dashboard: open obligations by status, severity and deadline | Should | Counts and chart match the database |
| FR10 | Plain-language change summary per circular | Should | A 3 to 5 line summary with clause references |
| FR11 | Export the action plan to CSV or PDF | Should | A file downloads with all approved items |
| FR12 | Employee Q&A grounded only in approved policies | Bonus | Refuses to answer when no policy supports it |
| FR13 | Personal-data discovery: scan a sample database and flag DPDP-sensitive fields | Bonus | Flags columns like Aadhaar, phone and email |
| FR14 | Monitor regulator websites for new circulars | Bonus | Skip unless everything else is done |

## 7. AI design

The AI layer is four small, separate LLM tasks rather than one giant prompt, because each one can be tested, cached and fixed on its own.

**Task 1: obligation extraction.** Send one circular section at a time (about 2 to 4 pages). Ask for JSON only, validated by Pydantic. If validation fails, retry once with the error message.

```json
{
  "obligations": [
    {
      "summary": "Report cyber incidents to the regulator",
      "action": "Report incident within the stated window",
      "responsible_function": "IT Security",
      "deadline": "2026-12-31",
      "clause_id": "Para 4.2(b)",
      "page": 7,
      "source_quote": "exact sentence copied from the circular",
      "llm_confidence": 0.82
    }
  ]
}
```

**Task 2: mapping.** Embed every obligation, policy section and control with a local model. Take the top 3 by cosine similarity, then ask the LLM to pick the best match or answer "none".

**Task 3: gap analysis.** Given the obligation and its matched control text, the LLM returns a status (Covered, Partial, Gap), a severity (High, Medium, Low) and a one-sentence reason that quotes the control text it relied on.

**Task 4: action drafting.** For each Partial or Gap, the LLM writes a task title, the owner (taken from the control register, never invented) and a redline-style policy update.

**Confidence score.** Combine three signals so the number means something. The weights are a starting point to tune on your sample data.

```latex
confidence = 0.4 \times llm\_confidence + 0.4 \times quote\_match + 0.2 \times map\_similarity
```

Here quote\_match is 1 if the quoted text is found verbatim in the page text, 0.5 if found after normalising whitespace, and 0 if missing. Anything below 0.6 shows a red "Needs careful review" badge and sorts to the top of the officer queue.

**Guardrails**

- The LLM may only use the text it is given. The prompt says: if the clause is not in the provided text, return nothing.
- Owners and policy names must come from the uploaded register. Reject any value that is not in it.
- Severity is a rule plus the LLM: deadline within 30 days or no matching control raises it.
- Cache every call by hash of the input, so reruns are free and demo-safe.
- Show a clear "AI-generated, pending review" label until an officer approves.

## 8. Data model and sample data

Seven SQLite tables are enough, and the audit table is append-only so it can be trusted.

| Table | Key fields |
| --- | --- |
| circulars | id, title, regulator, issue\_date, file\_path, page\_count |
| obligations | id, circular\_id, summary, action, responsible\_function, deadline, clause\_id, page, source\_quote, confidence, status (pending, approved, edited, rejected) |
| policies | id, title, section, text |
| controls | id, name, description, owner, system, policy\_id |
| mappings | obligation\_id, control\_id, policy\_id, similarity, coverage (covered, partial, gap), severity, reason |
| actions | id, obligation\_id, owner, title, draft\_update, due\_date, state |
| audit\_log | id, timestamp, actor, entity, entity\_id, action, before\_json, after\_json |

**Sample data plan (do this in hour 1, in parallel)**

- **Circulars:** pick 3 to 5 short public PDFs from RBI, SEBI and IRDAI, plus the DPDP Act, 2023 or its rules. Choose ones with numbered clauses so citations are clean. Open each one yourself and confirm the text is selectable, not a scanned image.
- **Policy handbook:** have the LLM draft 6 to 8 short mock policies (KYC, information security, data privacy, outsourcing, grievance handling, record retention). Deliberately leave 4 to 6 obligations uncovered so the demo shows real gaps.
- **Control register:** a 15 to 20 row spreadsheet with control name, description, owner, system and linked policy. Make a few controls only partly match, so you get Partial results too.

## 9. Architecture and tech stack

Everything runs on one laptop with free tools: a React frontend talks to a FastAPI backend, which uses SQLite, local embeddings and a free-tier LLM API behind a single switchable wrapper.

&#91;embedded content: architecture · frontend, backend, 3 services\]

The frontend only talks to the backend over REST. The backend alone touches the database, the embeddings and the LLM wrapper.

| Layer | Choice | Why |
| --- | --- | --- |
| Frontend | React + Vite, Tailwind CSS, Recharts, React Router | Fast setup, free, good dashboard charts |
| Backend | Python, FastAPI, Uvicorn, Pydantic | Auto API docs at /docs, strict JSON validation |
| Database | SQLite with SQLAlchemy | One file, zero setup, enough for the demo |
| PDF parsing | PyMuPDF (fitz) | Text with page numbers for citations |
| Spreadsheets | pandas + openpyxl | Read the control register, export results |
| Main LLM | Google Gemini free tier (Flash model) via AI Studio key | Free, large context, good at JSON |
| Backup LLM | Groq free tier (Llama 3.3 70B) | Very fast, second key if one is rate-limited |
| Offline LLM | Ollama with Llama 3.1 8B or Qwen 2.5 | Works with no internet if the laptop has 16 GB RAM |
| Embeddings | sentence-transformers all-MiniLM-L6-v2, local | Free, no API calls, NumPy cosine is enough at this size |
| Hosting | Run locally. Optional: Vercel (frontend), Render free tier (backend) | Local avoids cold starts during the demo |
| Tools | VS Code, Git and GitHub, python-dotenv | Keep keys in .env, never commit them |

Free-tier limits and model names change often, so check them in each provider's dashboard before you start. Put all provider calls behind one `llm.py` with a config switch, so changing provider is one line.

**Suggested repository layout**

```text
/backend   main.py, llm.py, ingest.py, extract.py, verify.py,
           mapping.py, gaps.py, actions.py, models.py, audit.py
/frontend  src/pages: Dashboard, Circulars, Review, AuditLog
/data      circulars/, policies/, control_register.xlsx, cache.db
.env       GEMINI_API_KEY, GROQ_API_KEY   (never commit)
```

## 10. UI screens and API

Four screens cover the whole story. Build the Review screen first and most carefully, because it is the one judges will remember.

| Screen | What it shows |
| --- | --- |
| Dashboard | Counts of open obligations by status and severity, deadline list, and a Pending review badge |
| Circulars | Upload or select a circular, run the pipeline, see the plain-language change summary |
| Review (hero screen) | Left: AI finding, status, severity, confidence, mapped control, drafted action. Right: source PDF page with the quoted clause highlighted. Buttons: Approve, Edit, Reject |
| Audit log | Time-ordered table of every decision with before and after values, filterable by user and entity |

**API endpoints**

| Method and path | Purpose |
| --- | --- |
| POST /circulars | Upload a PDF and store parsed pages |
| POST /circulars/{id}/process | Run extract, verify, map, gaps and actions |
| GET /obligations | List with filters: status, severity, circular |
| GET /obligations/{id} | One finding with source quote, mapping and drafted action |
| PATCH /obligations/{id} | Approve, edit or reject (writes an audit row) |
| GET /dashboard | Aggregated counts for the charts |
| GET /audit | Audit log entries |
| GET /export | CSV of approved actions |

## 11. 12-hour build plan

The plan front-loads the backend pipeline and keeps the last two hours for caching, testing and the demo, because a working demo beats an extra feature. Hours are counted from the moment you start coding.

| Hours | Backend and AI | Frontend | Data and demo |
| --- | --- | --- | --- |
| 0 to 1 | Repo, FastAPI skeleton, SQLite models, `llm.py` with provider switch | Vite + Tailwind scaffold, routes, layout | Download 3 to 5 circulars, draft policies and control register |
| 1 to 3 | PDF parsing, extraction prompt, Pydantic schema, quote verification, confidence | Circulars page and upload | Load data, hand-check 10 extracted obligations |
| 3 to 5 | Embeddings, mapping, gap analysis, severity rules | Obligations table with filters | Tune prompts on real output |
| 5 to 7 | Action drafting, PATCH endpoint, audit log writer | Review screen with source highlight | Write the 3-minute demo script |
| 7 to 9 | Dashboard endpoint, export, change summaries | Dashboard charts, Audit log page | Seed realistic demo state |
| 9 to 10 | Bonus only if all FR1 to FR8 pass: policy Q&A | Polish, empty and error states | Screenshots for submission |
| 10 to 11 | Cache all LLM output, test full flow twice, fix bugs | Fix UI bugs | Rehearse demo end to end |
| 11 to 12 | Freeze code. No new features | Freeze | README, backup demo video, submission |

**Team split (adjust to your team size)**

- **1 person:** build backend first, then a simple Streamlit-style React page. Cut FR9 to FR11.
- **2 people:** one on backend and AI, one on frontend, data and demo.
- **3 people:** backend and AI, frontend, and a third on data, prompt tuning, testing and demo.

**Rule for the whole day:** at every checkpoint, ask whether FR1 to FR8 still work end to end. If not, stop adding anything.

## 12. Demo script and how to win

Tell one story in under 3 minutes: a new circular arrives, and by the end a compliance officer has signed off a cited action plan. Judges score clarity of that story more than the number of features.

**The 3-minute script**

1. **Problem (20 s).** "A new circular lands. Today a team reads it by hand and chases owners by email."
2. **Ingest (20 s).** Upload a circular. Show the extracted obligations appear, each with clause ID and page.
3. **Proof (30 s).** Open one finding. Show the source PDF page with the clause highlighted beside the AI's quote. Point to the confidence score.
4. **Mapping and gap (40 s).** Show the matched control, the Gap status and the High severity, with the reason.
5. **Action (30 s).** Show the drafted policy update and the task assigned to the control owner.
6. **Human in the loop (30 s).** As the officer, edit one finding, reject a low-confidence one, approve the rest.
7. **Audit and dashboard (20 s).** Show the audit trail with before and after, then the dashboard counts.

**What judges look for, and how you answer it**

| Judge question | Your answer |
| --- | --- |
| Can I trust the AI? | Clause citation, verified quote, confidence score, mandatory sign-off |
| Is it real or a mockup? | Real PDFs parsed live, a real database, working approve, edit and reject |
| Does it solve the stated problem? | The four minimum-scope items shown in order |
| Is it practical? | Built on free tools, runs offline, owners come from the control register |
| What is next? | Regulator website monitoring, ticketing integration, multi-tenant roles |

**Presentation tips:** open with the pain, not the tech. Have a backup video ready. Pre-load the demo state so nothing depends on live API calls.

## 13. Risks and definition of done

The biggest risks are free-tier API limits and unreliable PDF text, and both have a cheap fix you can apply in the first two hours.

| Risk | Likelihood | Mitigation |
| --- | --- | --- |
| Free LLM rate limit or outage mid-demo | High | Cache every response, second provider key, Ollama as offline fallback, pre-processed demo state |
| Scanned or messy PDF gives bad text | Medium | Choose text-based PDFs, check each in hour 1, keep sections short |
| LLM invents a clause or deadline | Medium | Verbatim quote check, low-confidence flag, officer sign-off |
| Invalid JSON from the LLM | Medium | Pydantic validation, one retry with the error, shorter chunks |
| Scope creep into bonus features | High | Freeze FR1 to FR8 first, bonus only after hour 9 |
| Frontend takes longer than planned | Medium | Build Review screen first, use simple tables, skip animations |
| Wrong owners or policies in drafts | Low | Constrain to values from the register and reject anything else |

**Definition of done (tick before you submit)**

- [ ] 3 or more real circulars processed, 25 or more obligations extracted
- [ ] Every obligation shows clause ID, page, verbatim quote and confidence
- [ ] Source page with highlighted clause visible on the Review screen
- [ ] Every obligation has a Covered, Partial or Gap status with severity
- [ ] Every gap has a drafted action assigned to a register-listed owner
- [ ] Approve, edit and reject all work and each writes an audit row
- [ ] Dashboard counts match the database
- [ ] Demo runs fully from cache with Wi-Fi off
- [ ] README with setup steps, architecture and the AI-assistance disclosure
- [ ] Backup demo video recorded and submission uploaded on HackPro
