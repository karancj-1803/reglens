"""Executive briefing for one circular (gap 4): a two-page, printable summary for a CRO or Board committee.

Built only from data already in the database, so it needs no LLM and works offline. It covers findings the
Compliance Officer approved or edited; pending and rejected findings are counted but never presented as fact.
The circular summary is the one AI-written part and is labelled as not separately reviewed.
"""
import json
from datetime import date
from html import escape

from sqlalchemy import select
from sqlalchemy.orm import Session

from models import Action, Circular, Control, Mapping, Obligation, Policy
from priority import priority

SEV_ORDER = {"high": 0, "medium": 1, "low": 2}
COV_ORDER = {"gap": 0, "partial": 1, "covered": 2}
ATTENTION_ROWS = 8  # keeps the briefing to two printed pages; the CSV export carries the full list
SCHEDULE_ROWS = 10
SUMMARY_POINTS = 5
STATE_LABEL = {"open": "Open", "in_progress": "In progress", "done": "Done", "needs_rereview": "Needs re-review"}


def collect(db: Session, circ: Circular, today: date | None = None) -> dict:
    today = today or date.today()
    all_obs = db.scalars(select(Obligation).where(Obligation.circular_id == circ.id,
                                                  Obligation.is_synthetic.is_(False))).all()
    reviewed = [o for o in all_obs if o.status in ("approved", "edited")]
    ids = [o.id for o in reviewed]
    maps = {m.obligation_id: m for m in db.scalars(select(Mapping).where(Mapping.obligation_id.in_(ids)))}
    acts = {a.obligation_id: a for a in db.scalars(select(Action).where(Action.obligation_id.in_(ids)))}
    controls = {c.id: c for c in db.scalars(select(Control))}
    policies = {p.id: p for p in db.scalars(select(Policy))}

    matrix = {cov: {sev: 0 for sev in SEV_ORDER} for cov in COV_ORDER}
    unmapped = 0
    work: list[dict] = []  # reviewed findings that need something done: Gap or Partial
    for o in reviewed:
        m = maps.get(o.id)
        if m is None:
            unmapped += 1
            continue
        matrix[m.coverage][m.severity] += 1
        if m.coverage == "covered":
            continue
        pr = priority(m.severity, m.coverage, o.deadline, o.deadline_kind, today)
        a, c, p = acts.get(o.id), controls.get(m.control_id), policies.get(m.policy_id)
        work.append({"id": o.id, "clause": o.clause_id, "page": o.page, "summary": o.summary,
                     "coverage": m.coverage, "severity": m.severity, "score": pr["score"],
                     "control": c.name if c else None,
                     "policy_key": p.id if p else None, "policy_title": p.title if p else None,
                     "policy_section": p.section if p else None,
                     "owner": (a.owner if a else None) or o.responsible_function or "Unassigned",
                     "deadline": o.deadline, "deadline_kind": o.deadline_kind, "days": pr["days_to_deadline"],
                     "state": STATE_LABEL.get(a.state) if a else None})

    attention_all = sorted((w for w in work if w["severity"] in ("high", "medium")),
                           key=lambda w: (SEV_ORDER[w["severity"]], COV_ORDER[w["coverage"]], -w["score"], w["id"]))

    by_policy: dict[int, dict] = {}
    no_policy = 0
    for w in work:
        if w["policy_key"] is None:
            no_policy += 1
            continue
        g = by_policy.setdefault(w["policy_key"], {"title": w["policy_title"], "section": w["policy_section"],
                                                   "findings": 0, "high": 0})
        g["findings"] += 1
        g["high"] += w["severity"] == "high"
    policy_rows = sorted(by_policy.values(), key=lambda g: (-g["high"], -g["findings"], g["title"], g["section"]))

    dated = sorted((w for w in work if w["deadline_kind"] == "absolute"), key=lambda w: (w["deadline"], w["id"]))
    relative = [w for w in work if w["deadline_kind"] == "relative"]
    schedule_all = dated + relative

    try:
        points = json.loads(circ.summary) if circ.summary else []
    except ValueError:
        points = []
    return {
        "circular": {"title": circ.title, "regulator": circ.regulator, "issue_date": circ.issue_date,
                     "pages": circ.page_count, "sha": (circ.file_sha256 or "")[:12]},
        "generated": today.isoformat(),
        "counts": {"extracted": len(all_obs), "reviewed": len(reviewed),
                   "pending": sum(o.status == "pending" for o in all_obs),
                   "rejected": sum(o.status == "rejected" for o in all_obs),
                   "needs_work": len(work), "unmapped": unmapped},
        "summary": [p for p in points if isinstance(p, dict) and p.get("text")][:SUMMARY_POINTS],
        "summary_total": sum(1 for p in points if isinstance(p, dict) and p.get("text")),
        "matrix": matrix,
        "attention": attention_all[:ATTENTION_ROWS], "attention_total": len(attention_all),
        "policies": policy_rows, "no_policy": no_policy,
        "schedule": schedule_all[:SCHEDULE_ROWS], "schedule_total": len(schedule_all),
        "no_deadline": len(work) - len(schedule_all),
    }


def _cap(s: str | None) -> str:
    return (s or "").capitalize()


def _when(w: dict) -> str:
    if w["deadline_kind"] == "absolute":
        d = w["days"]
        tail = "" if d is None else f" ({-d} days overdue)" if d < 0 else " (today)" if d == 0 else f" ({d} days)"
        return f"{w['deadline']}{tail}"
    return w["deadline"] or "No date stated"


def _clause(clause: str) -> str:
    """The last crumb of a clause path ("1.9. Exceptions > II. Exception grant" -> "II. Exception grant"); the full
    path stays in the review screen. Keeps the clause column narrow."""
    last = (clause or "").split(" > ")[-1].strip()
    return last if len(last) <= 16 else last[:15] + "…"


def _when_html(w: dict) -> str:
    """Date on one line, the day count beneath it, so the deadline column stays narrow."""
    text = _when(w)
    date_part, sep, tail = text.partition(" (")
    return f"{_e(date_part)}<br><span class=note>({_e(tail)}</span>" if sep else _e(text)


def _scope_line(c: dict) -> str:
    base = (f"Based on {c['reviewed']} of {c['extracted']} extracted obligations that the Compliance Officer has "
            f"approved or edited.")
    if c["pending"] or c["rejected"]:
        base += f" {c['pending']} pending and {c['rejected']} rejected findings are excluded."
    return base


def _meta(d: dict) -> str:
    c = d["circular"]
    return " · ".join(x for x in (c["regulator"], f"issued {c['issue_date']}" if c["issue_date"] else "",
                                  f"{c['pages']} pages", f"generated {d['generated']}") if x)


# ---------------------------------------------------------------- HTML

CSS = """
:root{--canvas:#fafafa;--surface:#fff;--hair:#e4e4e7;--div:#d4d4d8;--ink:#09090b;--muted:#52525b;--gap:#b91c1c;--partial:#a16207;--covered:#15803d}
*{box-sizing:border-box}
html{background:var(--canvas)}
body{margin:0;color:var(--ink);background:var(--canvas);font:9.5pt/1.4"Plus Jakarta Sans","Segoe UI Variable Text","Segoe UI",system-ui,sans-serif;font-variant-numeric:tabular-nums}
main{max-width:210mm;margin:0 auto;padding:14mm 14mm 18mm;background:var(--surface);border-inline:1px solid var(--hair);min-height:100vh}
h1{font-size:17pt;line-height:1.2;margin:0 0 2mm;letter-spacing:-.01em}
h2{font-size:10.5pt;margin:6mm 0 2mm;padding-top:3mm;border-top:1px solid var(--div);break-after:avoid}
.meta,.note{color:var(--muted);font-size:9pt;margin:0}
.scope{margin:3mm 0 0;font-size:9pt}
.mono{font-family:"JetBrains Mono","Cascadia Mono",ui-monospace,Consolas,monospace;font-size:8.5pt}
table{width:100%;border-collapse:collapse;font-size:8.5pt;margin:2mm 0}
table.m{width:auto;min-width:78mm}
table.m td,table.m th{padding-right:6mm}
th{text-align:left;font-weight:600;color:var(--muted);border-bottom:1px solid var(--div);padding:1.2mm 2mm 1.2mm 0}
td{border-bottom:1px solid var(--hair);padding:1.1mm 2mm 1.1mm 0;vertical-align:top}
td.nw{white-space:nowrap}
tr{break-inside:avoid}
td.n,th.n{text-align:right;padding-right:3mm}
.gap{color:var(--gap);font-weight:600}.partial{color:var(--partial);font-weight:600}.covered{color:var(--covered);font-weight:600}
ul.points{margin:1mm 0;padding-left:5mm}ul.points li{margin-bottom:1.2mm}
.tag{display:inline-block;border:1px solid var(--hair);border-radius:4px;padding:0 1.2mm;color:var(--muted);margin-left:1mm}
.bar{display:flex;gap:3mm;align-items:center;justify-content:space-between;margin:0 0 6mm}
button{font:inherit;font-weight:600;color:#fff;background:#18181b;border:0;border-radius:6px;padding:2mm 4mm;cursor:pointer}
footer{margin-top:6mm;padding-top:2mm;border-top:1px solid var(--hair);color:var(--muted);font-size:8.5pt}
@page{size:A4;margin:11mm}
@media print{html,body{background:#fff}main{max-width:none;padding:0;border:0;min-height:0}.noprint{display:none}h2{margin-top:4.5mm}}
"""


def _e(v: object) -> str:
    return escape("" if v is None else str(v))


def _tr(cells: list[str]) -> str:
    return "<tr>" + "".join(cells) + "</tr>"


def render_html(d: dict) -> str:
    c, k = d["circular"], d["counts"]
    out = ["<!doctype html><html lang=en><head><meta charset=utf-8>"
           "<meta name=viewport content='width=device-width,initial-scale=1'>"
           f"<title>Executive briefing: {_e(c['title'])}</title><style>{CSS}</style></head><body><main>",
           "<div class='bar noprint'><span class=note>Print this page or choose Save as PDF.</span>"
           "<button type=button onclick='window.print()'>Print or save as PDF</button></div>",
           f"<h1>{_e(c['title'])}</h1><p class=meta>{_e(_meta(d))}</p><p class=scope>{_e(_scope_line(k))}</p>",
           "<h2>1. What the circular requires</h2>"]
    if d["summary"]:
        out.append("<ul class=points>" + "".join(
            f"<li>{_e(p['text'])}" + "".join(f"<span class='tag mono'>{_e(cl)}</span>" for cl in p.get("clauses", []))
            + "</li>" for p in d["summary"]) + "</ul>")
        out.append("<p class=note>AI-generated from the extracted obligations; not separately reviewed by an officer."
                   + (f" Showing {len(d['summary'])} of {d['summary_total']} points." if d["summary_total"] > len(d["summary"]) else "")
                   + "</p>")
    else:
        out.append("<p class=note>No summary has been generated for this circular.</p>")

    out.append("<h2>2. Exposure</h2><table class=m><thead><tr><th>Coverage</th><th class=n>High</th><th class=n>Medium</th>"
               "<th class=n>Low</th></tr></thead><tbody>")
    for cov in ("gap", "partial", "covered"):
        m = d["matrix"][cov]
        out.append(_tr([f"<td class={cov}>{_cap(cov)}</td>"] + [f"<td class=n>{m[s]}</td>" for s in SEV_ORDER]))
    out.append("</tbody></table>")
    if k["unmapped"]:
        out.append(f"<p class=note>{k['unmapped']} approved findings have not been analysed against controls "
                   "and are not counted above.</p>")
    if d["attention"]:
        out.append("<table><thead><tr><th>Clause</th><th>Obligation</th><th>Coverage</th><th>Severity</th>"
                   "<th>Control</th><th>Owner</th><th>Deadline</th></tr></thead><tbody>")
        for w in d["attention"]:
            out.append(_tr([f"<td class='mono nw'>{_e(_clause(w['clause']))}<br>p.{w['page']}</td>", f"<td>{_e(w['summary'])}</td>",
                            f"<td class={w['coverage']}>{_cap(w['coverage'])}</td>", f"<td>{_cap(w['severity'])}</td>",
                            f"<td>{_e(w['control'] or 'None matched')}</td>", f"<td>{_e(w['owner'])}</td>",
                            f"<td class=nw>{_when_html(w)}</td>"]))
        out.append("</tbody></table>")
        more = d["attention_total"] - len(d["attention"])
        if more > 0:
            out.append(f"<p class=note>{more} further high and medium findings are in the CSV action plan.</p>")
    else:
        out.append("<p class=note>No approved high or medium severity gaps.</p>")

    out.append("<h2>3. Affected policies</h2>")
    if d["policies"] or d["no_policy"]:
        out.append("<table><thead><tr><th>Policy</th><th>Section</th><th class=n>Findings needing work</th>"
                   "<th class=n>High severity</th></tr></thead><tbody>")
        for g in d["policies"]:
            out.append(_tr([f"<td>{_e(g['title'])}</td>", f"<td>{_e(g['section'])}</td>",
                            f"<td class=n>{g['findings']}</td>", f"<td class=n>{g['high']}</td>"]))
        if d["no_policy"]:
            out.append(_tr(["<td colspan=2>No existing policy section (new policy text needed)</td>",
                            f"<td class=n>{d['no_policy']}</td>", "<td></td>"]))
        out.append("</tbody></table>")
    else:
        out.append("<p class=note>No approved gaps or partial coverage touch an existing policy.</p>")

    out.append("<h2>4. Implementation schedule</h2>")
    if d["schedule"]:
        out.append("<table><thead><tr><th>Deadline</th><th>Clause</th><th>Obligation</th><th>Owner</th>"
                   "<th>Task status</th></tr></thead><tbody>")
        for w in d["schedule"]:
            out.append(_tr([f"<td class=nw>{_when_html(w)}</td>", f"<td class='mono nw'>{_e(_clause(w['clause']))}</td>",
                            f"<td>{_e(w['summary'])}</td>", f"<td>{_e(w['owner'])}</td>",
                            f"<td>{_e(w['state'] or 'No task drafted')}</td>"]))
        out.append("</tbody></table>")
        more = d["schedule_total"] - len(d["schedule"])
        if more > 0:
            out.append(f"<p class=note>{more} further dated items are in the CSV action plan.</p>")
    else:
        out.append("<p class=note>None of the findings needing work states a deadline.</p>")
    if d["no_deadline"]:
        out.append(f"<p class=note>{d['no_deadline']} findings needing work state no deadline.</p>")

    out.append("<footer>RegLens. AI-assisted analysis; findings shown were approved or edited by the Compliance "
               f"Officer. Source file SHA-256 {_e(c['sha'])}. Every decision is in the hash-chained audit log."
               "</footer></main></body></html>")
    return "".join(out)


# ---------------------------------------------------------------- Markdown

def _md(v: object) -> str:
    return ("" if v is None else str(v)).replace("|", "\\|").replace("\r", " ").replace("\n", " ")


def render_markdown(d: dict) -> str:
    c, k = d["circular"], d["counts"]
    L = [f"# Executive briefing: {_md(c['title'])}", "", _md(_meta(d)), "", _scope_line(k), "",
         "## 1. What the circular requires", ""]
    if d["summary"]:
        for p in d["summary"]:
            cl = f" [{', '.join(p.get('clauses', []))}]" if p.get("clauses") else ""
            L.append(f"- {_md(p['text'])}{_md(cl)}")
        extra = f" Showing {len(d['summary'])} of {d['summary_total']} points." if d["summary_total"] > len(d["summary"]) else ""
        L += ["", f"_AI-generated from the extracted obligations; not separately reviewed by an officer.{extra}_"]
    else:
        L.append("No summary has been generated for this circular.")
    L += ["", "## 2. Exposure", "", "| Coverage | High | Medium | Low |", "|---|---:|---:|---:|"]
    for cov in ("gap", "partial", "covered"):
        m = d["matrix"][cov]
        L.append(f"| {_cap(cov)} | {m['high']} | {m['medium']} | {m['low']} |")
    if k["unmapped"]:
        L += ["", f"{k['unmapped']} approved findings have not been analysed against controls and are not counted above."]
    if d["attention"]:
        L += ["", "| Clause | Obligation | Coverage | Severity | Control | Owner | Deadline |", "|---|---|---|---|---|---|---|"]
        for w in d["attention"]:
            L.append(f"| {_md(w['clause'])} (p.{w['page']}) | {_md(w['summary'])} | {_cap(w['coverage'])} | "
                     f"{_cap(w['severity'])} | {_md(w['control'] or 'None matched')} | {_md(w['owner'])} | "
                     f"{_md(_when(w))} |")
        more = d["attention_total"] - len(d["attention"])
        if more > 0:
            L += ["", f"{more} further high and medium findings are in the CSV action plan."]
    else:
        L += ["", "No approved high or medium severity gaps."]
    L += ["", "## 3. Affected policies", ""]
    if d["policies"] or d["no_policy"]:
        L += ["| Policy | Section | Findings needing work | High severity |", "|---|---|---:|---:|"]
        L += [f"| {_md(g['title'])} | {_md(g['section'])} | {g['findings']} | {g['high']} |" for g in d["policies"]]
        if d["no_policy"]:
            L.append(f"| No existing policy section (new policy text needed) |  | {d['no_policy']} |  |")
    else:
        L.append("No approved gaps or partial coverage touch an existing policy.")
    L += ["", "## 4. Implementation schedule", ""]
    if d["schedule"]:
        L += ["| Deadline | Clause | Obligation | Owner | Task status |", "|---|---|---|---|---|"]
        L += [f"| {_md(_when(w))} | {_md(w['clause'])} | {_md(w['summary'])} | {_md(w['owner'])} | "
              f"{_md(w['state'] or 'No task drafted')} |" for w in d["schedule"]]
        more = d["schedule_total"] - len(d["schedule"])
        if more > 0:
            L += ["", f"{more} further dated items are in the CSV action plan."]
    else:
        L.append("None of the findings needing work states a deadline.")
    if d["no_deadline"]:
        L += ["", f"{d['no_deadline']} findings needing work state no deadline."]
    L += ["", "---", "RegLens. AI-assisted analysis; findings shown were approved or edited by the Compliance "
          f"Officer. Source file SHA-256 {c['sha']}. Every decision is in the hash-chained audit log.", ""]
    return "\n".join(L)
