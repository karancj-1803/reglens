# RegLens: 3-minute demo runbook

One story: **a regulator's circular becomes a cited, reviewed action plan, and nothing is final without a human.**
Numbers below were true when this was written (241 findings from two real circulars, 11 approved, 1 edited, 1 rejected). Re-check them on the Dashboard before presenting.

## Before you present (10 minutes, do this once)

1. **Start the API and UI** (two terminals):
   ```powershell
   cd D:\reglens\backend; ..\.venv\Scripts\python -m uvicorn main:app --port 8000
   cd D:\reglens\frontend; npm run dev
   ```
2. **Go offline-safe.** In `.env` set `LLM_PRIMARY=cache_only`, then restart the API. Nothing in this runbook needs a live LLM; every response is replayed from `data/cache/`. If anything tries the network it fails loudly instead of hanging.
3. **Check the state** at `http://localhost:5173/dashboard`: 241 obligations, about 228 pending, 11 approved, 1 edited, 1 rejected. Sign in as the **Compliance Officer** demo account (one click on the sign-in page); the role shows top right.
4. **Reset if you have rehearsed** (stop the API first):
   ```powershell
   copy D:\reglens\data\reglens.pre-demo.bak D:\reglens\data\reglens.db     # back to all-pending
   cd D:\reglens\backend; ..\.venv\Scripts\python demo_seed.py               # re-create the demo mix
   ```
   If you ran the tripwire, open **Review > Demo tools** (bottom of the queue) and click **Clear demo findings** first, or just reset as above.
5. **Record a backup video** of this exact run. If the laptop fails, play it.

## The run (about 3:00)

| Time | Screen | Do | Say |
| --- | --- | --- | --- |
| 0:00 | none | Face the room | "A new circular lands. Today a team reads it by hand, decides which policies are hit, and chases owners by email. Missed changes become penalties. We built an analyst that never forgets a clause, never acts without a citation, and never decides without a human." |
| 0:20 | **Circulars** | Point at the two cards and the stored summary under each. **Do not click the step buttons.** | "Two real circulars: the RBI IT Governance Directions and IRDAI's cyber guidelines. 241 obligations extracted, each with its clause and page. This plain-language summary is labelled AI-generated, and every point cites real clauses. A made-up citation is dropped automatically." |
| 0:45 | **Review** | Open the first item in the queue (the IT risk framework finding). Point at the yellow highlight on the right. Point at the amber banner and the confidence bars. | "Left is what the AI says. Right is the actual PDF page with the clause highlighted. The confidence is not a vibe: 40% the AI's own certainty, 40% whether its quote really exists in the document, 20% how well it matches our controls. This one only got a near match, so it is flagged for careful review, and it sorts to the front of the queue." |
| 1:10 | **Review** | Open **Demo tools** (bottom of the queue), click **Inject a fake clause**. Wait for the message. The fake lands at the top of the queue and is selected. | "Let me prove that. I just injected a clause the AI invented, with 95% certainty. The checker searched the whole document, found nothing, and flagged it: red banner, confidence 0.38, top of the queue. A hallucination cannot reach a decision unnoticed." Press **R**, type "fabricated", press Enter to confirm. Then click **Clear demo findings**. |
| 1:40 | **Review** | Press **J** three times to reach "Have clear communication plans for escalation and reporting to the Board, CERT-In and RBI". | "Now a real gap. Our incident policy says: 'Escalation to external parties is at management discretion.' RBI says we must proactively notify CERT-In and RBI. The AI quotes our own control, says Partial, High severity, and drafts the exact policy amendment, assigned to IT Security. The owner always comes from our control register, never invented." |
| 2:10 | **Review** | Press **A** to approve it. Then **Audit log** > **Verify chain**. | "Nothing is final until the officer decides. Approve, edit or reject: every decision is written to a hash-chained audit log with before and after. Verify chain proves no row was altered." |
| 2:30 | **Dashboard** | Show tiles and charts. Click **Export approved plan (CSV)**. | "The Head of Compliance sees what is open by status, severity and coverage, and exports the approved plan. 75 high-severity findings, 139 open gaps. The deadline radar is empty because these two circulars have no calendar dates. Load a dated circular and it fills." |
| 2:50 | none | Face the room | "Built on free tools, runs offline from cache. Next: amendment diffs between circular versions, regulator monitoring, and ticketing integration." |

## If something goes wrong

| Problem | Fix |
| --- | --- |
| Page shows "Error: 502" | The API is not up yet. Wait 3 seconds and reload. |
| A page is blank or stale after you restarted the API | Hard reload the browser (Ctrl+Shift+R). |
| Summarise or any step says "Offline and not cached" | You changed an input. A summary's cache key includes the finding text, so **editing or rejecting a real finding breaks that circular's cached Summarise**. The stored summary still displays; only re-running fails. To regenerate: switch `.env` to `LLM_PRIMARY=gemini`, restart, click it once, switch back. This is why the run never clicks Summarise or the step buttons. |
| Source page image is missing | The PDF in `data/circulars/` was moved or renamed. Put it back. |
| The queue is empty | Filter set to a status with nothing in it. Set Status to **Pending**. |
| Anything else | Play the backup video. Do not debug live. |

## Questions you will get

| Question | Answer |
| --- | --- |
| Can I trust the AI? | Every finding has a clause, page and verbatim quote that is machine-checked against the PDF. A fabricated quote is caught (we showed it). Confidence is computed, not asked for. And an officer must decide. |
| Is this real or a mockup? | Real PDFs, parsed live into a real database, real LLM extraction cached for the demo, working approve, edit and reject with an audit trail. |
| How accurate is the extraction? | We have **not** measured recall or precision. We spot-checked about ten findings by hand and the quotes are machine-verified, but we have no golden test set yet. Say so plainly. |
| Does confidential data go to a third party? | Yes. Circular text and our policy snippets are sent to Gemini or Groq. The circulars are public, but for real internal policies you would use a private or on-prem model. The LLM layer is one switchable file. |
| Why not one big prompt? | Four small tasks (extract, map, gap, draft) can each be tested, cached and fixed on their own. |
| What about scanned PDFs? | They are rejected at upload with a clear message, because we cannot verify quotes without selectable text. OCR is future work. |
| Is the severity trustworthy? | It is a judgement: an anchored rubric plus rules, not ground truth. The officer can disagree, and the audit log records it. |
| What is next? | Amendment diffs between circular versions, regulator-site monitoring, ticketing integration, multi-tenant roles. |

## Verified offline

The run was tested with `LLM_PRIMARY=cache_only` and a dead network proxy: the queue, source-page images, dashboard, CSV export, audit verify, tripwire inject, reject and clear, and approve all work with no network. The only offline failures are the step buttons and Summarise (see above), which the run does not use.

## Things not to claim

- **Do not say the decisions in the demo database are real.** The 13 pre-seeded decisions are simulated and labelled "Demo seed (simulated officer decision)" in the audit log. Say "a pre-loaded review state".
- **Do not claim SEBI coverage.** The two circulars are RBI and IRDAI.
- **Do not show the Amendments page as a real RBI amendment.** The diff is built and tested, but only on a synthetic amendment; there is no real pair loaded, so the page has nothing to compare in the demo database. If you get a real older/newer pair, load both, extract each, then compare (see the README). Until then, mention it as built but not yet run on real amendments.
- **Do not claim conflict detection or regulator monitoring.** They are not built.
- **Do not claim a measured accuracy figure.** There is none.
- The 95% certainty in the tripwire is a fixed demo value that represents an overconfident model. The catch itself is real.

## AI-assistance disclosure (for the submission README)

Code, tests and this runbook were written with Claude Code. The extraction, mapping, gap analysis, severity rating, drafting and summarising inside the product call Gemini (Groq as backup). All of it is labelled AI-generated until an officer approves it.
