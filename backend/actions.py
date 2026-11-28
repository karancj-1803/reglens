"""Draft tasks and policy updates for Partial and Gap findings (PRD Task 4, FR6).

Owners are constrained to the control register: anything the LLM invents is replaced by the matched
control's owner, then by a fuzzy match on the responsible function, else "Unassigned".
"""
import json

from rapidfuzz import fuzz, process
from sqlalchemy import select
from sqlalchemy.orm import Session

import llm
import registers
from models import Action, Circular, Mapping, Obligation
from schemas import ActionBatch, ActionItem

SYSTEM = """You help a compliance team close regulatory gaps. For each finding write:
- title: an imperative task title of at most 12 words.
- owner: chosen ONLY from the allowed_owners list, copied exactly. Never invent an owner.
- draft_update: a redline-style policy change under 120 words that cites the clause. If a \
policy_section is given, either `ADD to <section>: "<new wording>"` or `AMEND <section>: replace \
"<exact old words>" with "<new words>"`, using exact words from the policy text provided. If no \
policy section is given, write `NEW SECTION: <title>` followed by the draft wording.
Use only the information provided. Reply with ONLY JSON: {"actions": [{"obligation_id", "title", \
"owner", "draft_update"}]} with exactly one action per finding."""


def _resolve_owner(proposed: str, owners: list[str], control_owner: str | None, function: str) -> tuple[str, bool]:
    """Returns (owner, was_corrected)."""
    by_lower = {o.lower(): o for o in owners}
    if proposed and proposed.strip().lower() in by_lower:
        return by_lower[proposed.strip().lower()], False
    if control_owner:
        return control_owner, True
    hit = process.extractOne(function or "", owners, scorer=fuzz.WRatio, score_cutoff=70)
    return (hit[0] if hit else "Unassigned"), True


def _call(items: list[dict]) -> dict[int, ActionItem]:
    wanted = {i["obligation_id"] for i in items}
    res = llm.complete_json("actions", SYSTEM, "Draft actions for these findings:\n" + json.dumps(items, indent=1),
                            ActionBatch)
    return {a.obligation_id: a for a in res.actions if a.obligation_id in wanted}


def draft_actions(db: Session, circular_id: int, batch_size: int = 5, limit: int | None = None) -> dict:
    circ = db.get(Circular, circular_id)
    scope = registers.scope_for(db, circ.owner_id if circ else None)  # the circular owner's register, else the sample
    reg_controls = registers.controls(db, scope)
    owners = sorted({c.owner for c in reg_controls})
    controls = {c.id: c for c in reg_controls}
    policies = {p.id: p for p in registers.policies(db, scope)}
    has_action = select(Action.obligation_id)
    q = (select(Mapping, Obligation).join(Obligation, Obligation.id == Mapping.obligation_id)
         .where(Obligation.circular_id == circular_id, Obligation.status != "rejected",
                Mapping.coverage.in_(["partial", "gap"]), Mapping.obligation_id.not_in(has_action))
         .order_by(Obligation.id))
    rows = db.execute(q.limit(limit) if limit else q).all()
    stats = {"drafted": 0, "owner_corrected": 0, "missing": 0}

    items = []
    for m, o in rows:
        c, p = controls.get(m.control_id), policies.get(m.policy_id)
        items.append({
            "obligation_id": o.id, "clause": o.clause_id, "obligation": o.summary, "quote": o.source_quote,
            "responsible_function": o.responsible_function, "deadline": o.deadline,
            "coverage": m.coverage, "severity": m.severity, "reason": m.reason,
            "matched_control": {"name": c.name, "description": c.description, "owner": c.owner} if c else None,
            "policy_section": p.section if p else None, "policy_text": p.text if p else None,
            "allowed_owners": owners})

    results: dict[int, ActionItem] = {}
    for i in range(0, len(items), batch_size):
        batch = items[i:i + batch_size]
        got = _call(batch)
        missing = [b for b in batch if b["obligation_id"] not in got]
        if missing:
            got.update(_call(missing))
        results.update(got)

    for m, o in rows:
        a = results.get(o.id)
        if a is None:
            stats["missing"] += 1
            continue
        c = controls.get(m.control_id)
        owner, corrected = _resolve_owner(a.owner, owners, c.owner if c else None, o.responsible_function)
        stats["owner_corrected"] += corrected
        db.add(Action(obligation_id=o.id, owner=owner, title=a.title[:300], draft_update=a.draft_update,
                      due_date=o.deadline if o.deadline_kind == "absolute" else None, state="open"))
        stats["drafted"] += 1
    db.flush()
    return stats
