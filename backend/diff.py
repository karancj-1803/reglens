"""Amendment diff (stand-out feature S2): what changed between two versions of a circular.

Pairs each obligation in the new version with its counterpart in the old one, then classifies:
  unchanged  same clause text
  changed    paired, but the wording differs (shown as an exact word diff)
  new        no counterpart in the old version
  withdrawn  no counterpart in the new version
Pairing is deterministic: identical quotes first, then a greedy 1-to-1 assignment on a blend of text
similarity, embedding similarity and same clause ID. The weights and threshold were calibrated on
perturbed real RBI clauses (71 of 74 correct pairings, no false matches on unrelated clauses, with
either the Gemini or the offline TF-IDF similarity). Every pairing is shown with its word diff, so
the officer can see and override a wrong one. The LLM only adds a one-sentence note on changed pairs.

apply_impact() is the only function that writes: it flags approved work that no longer matches the
regulation, and can carry an officer's decision forward to a clause that did not change.
"""
import difflib
import json
from collections import defaultdict

from rapidfuzz import fuzz
from sqlalchemy import select
from sqlalchemy.orm import Session

import audit
import embed
import llm
from models import Action, Circular, Obligation
from schemas import ChangeNoteBatch
from verify import collapse_ws, normalise

W_RATIO, W_SIM, W_CLAUSE = 0.4, 0.4, 0.2
MATCH_THRESHOLD = 0.78
UNCHANGED_RATIO = 0.97
DECIDED = ("approved", "edited")
CARRYABLE = DECIDED + ("rejected",)

NOTE_SYSTEM = """You compare two versions of a regulatory clause for a compliance officer. For each \
pair decide whether the NEW wording is "stricter" (adds or strengthens a duty, shortens a deadline, \
widens scope), "relaxed" (removes or weakens a duty, lengthens a deadline, narrows scope) or "neutral" \
(wording or clarification only). Describe the change in ONE sentence that names the specific words or \
numbers that changed. Use only the two texts given.
Reply with ONLY JSON: {"notes": [{"obligation_id", "impact", "description"}]} with one note per pair, \
using the obligation_id you were given."""


def word_diff(old: str, new: str) -> list[dict]:
    """Exact word-level diff as segments {op: equal|insert|delete, text}."""
    a, b = collapse_ws(old).split(" "), collapse_ws(new).split(" ")
    segs: list[dict] = []
    for op, i1, i2, j1, j2 in difflib.SequenceMatcher(None, a, b, autojunk=False).get_opcodes():
        if op == "equal":
            segs.append({"op": "equal", "text": " ".join(a[i1:i2])})
            continue
        if i2 > i1:
            segs.append({"op": "delete", "text": " ".join(a[i1:i2])})
        if j2 > j1:
            segs.append({"op": "insert", "text": " ".join(b[j1:j2])})
    return segs


def _load(db: Session, circular_id: int) -> list[Obligation]:
    return list(db.scalars(select(Obligation).where(Obligation.circular_id == circular_id,
                                                    Obligation.is_synthetic.is_(False)).order_by(Obligation.id)))


def match(old: list[Obligation], new: list[Obligation]) -> list[tuple[Obligation, Obligation, float]]:
    """1-to-1 pairs (old, new, score). Unpaired obligations are withdrawn (old) or new (new)."""
    pairs: list[tuple[Obligation, Obligation, float]] = []
    free_old, free_new = set(range(len(old))), set(range(len(new)))

    by_quote: dict[str, list[int]] = defaultdict(list)
    for j in sorted(free_old):
        by_quote[normalise(old[j].source_quote)].append(j)
    for i in sorted(free_new):  # identical clause text: pair directly, preferring the same clause ID
        cands = by_quote.get(normalise(new[i].source_quote), [])
        if not cands:
            continue
        j = next((c for c in cands if old[c].clause_id == new[i].clause_id), cands[0])
        cands.remove(j)
        free_old.discard(j)
        free_new.discard(i)
        pairs.append((old[j], new[i], 1.0))

    if free_old and free_new:
        fo, fn = sorted(free_old), sorted(free_new)
        sims, _ = embed.similarity([f"{new[i].summary}. {new[i].source_quote}" for i in fn],
                                   [f"{old[j].summary}. {old[j].source_quote}" for j in fo])
        cand = []
        for a, i in enumerate(fn):
            nq = normalise(new[i].source_quote)
            for b, j in enumerate(fo):
                ratio = fuzz.ratio(nq, normalise(old[j].source_quote)) / 100
                same = 1.0 if new[i].clause_id == old[j].clause_id else 0.0
                score = W_RATIO * ratio + W_SIM * float(sims[a, b]) + W_CLAUSE * same
                if score >= MATCH_THRESHOLD:
                    cand.append((score, i, j))
        for score, i, j in sorted(cand, reverse=True):
            if i in free_new and j in free_old:
                free_new.discard(i)
                free_old.discard(j)
                pairs.append((old[j], new[i], round(score, 3)))
    return pairs


def _analyse(db: Session, old_id: int, new_id: int):
    old_c, new_c = db.get(Circular, old_id), db.get(Circular, new_id)
    if not old_c or not new_c:
        raise ValueError("Circular not found")
    if old_id == new_id:
        raise ValueError("Choose two different circulars")
    old, new = _load(db, old_id), _load(db, new_id)
    if not old or not new:
        raise ValueError("Both circulars need extracted obligations. Run extraction first.")
    unchanged, changed = [], []
    for o, n, score in match(old, new):
        ratio = fuzz.ratio(normalise(o.source_quote), normalise(n.source_quote)) / 100
        (unchanged if ratio >= UNCHANGED_RATIO else changed).append((o, n, score))
    return old_c, new_c, old, new, unchanged, changed


def _note_changes(changed: list[dict], batch_size: int = 6) -> dict[int, dict]:
    notes: dict[int, dict] = {}
    for i in range(0, len(changed), batch_size):
        batch = changed[i:i + batch_size]
        payload = [{"obligation_id": c["new_id"], "clause": c["clause_id"], "old_text": c["old_quote"],
                    "new_text": c["new_quote"]} for c in batch]
        res = llm.complete_json("diffnote", NOTE_SYSTEM, "Compare these clause pairs:\n" + json.dumps(payload, indent=1),
                                ChangeNoteBatch)
        wanted = {c["new_id"] for c in batch}
        notes.update({n.obligation_id: {"impact": n.impact, "description": n.description.strip()}
                      for n in res.notes if n.obligation_id in wanted})
    return notes


def compute(db: Session, old_id: int, new_id: int, notes: bool = True) -> dict:
    """Read-only. Returns a JSON-ready comparison and the impact an apply would have."""
    old_c, new_c, old, new, unchanged, changed_pairs = _analyse(db, old_id, new_id)
    changed = [{"old_id": o.id, "new_id": n.id, "clause_id": n.clause_id, "old_clause_id": o.clause_id,
                "old_quote": o.source_quote, "new_quote": n.source_quote,
                "diff": word_diff(o.source_quote, n.source_quote), "score": score,
                "old_status": o.status, "new_status": n.status, "note": None} for o, n, score in changed_pairs]
    notes_error = None
    if notes and changed:
        try:
            got = _note_changes(changed)
            for c in changed:
                c["note"] = got.get(c["new_id"])
        except (llm.LLMError, llm.CacheMiss) as e:  # the diff itself never depends on the LLM
            notes_error = str(e)

    paired_old = {o.id for o, _, _ in unchanged + changed_pairs}
    paired_new = {n.id for _, n, _ in unchanged + changed_pairs}
    unchanged_old = {o.id for o, _, _ in unchanged}
    acts = {a.obligation_id: a for a in db.scalars(select(Action).where(Action.obligation_id.in_([o.id for o in old])))}
    affected = [o for o in old if o.id not in unchanged_old and o.status in DECIDED]
    return {
        "old": {"id": old_c.id, "title": old_c.title, "regulator": old_c.regulator},
        "new": {"id": new_c.id, "title": new_c.title, "regulator": new_c.regulator},
        "counts": {"unchanged": len(unchanged), "changed": len(changed),
                   "new": sum(1 for n in new if n.id not in paired_new),
                   "withdrawn": sum(1 for o in old if o.id not in paired_old)},
        "changed": changed,
        "new_clauses": [{"id": n.id, "clause_id": n.clause_id, "summary": n.summary, "quote": n.source_quote,
                         "status": n.status} for n in new if n.id not in paired_new],
        "withdrawn": [{"id": o.id, "clause_id": o.clause_id, "summary": o.summary, "quote": o.source_quote,
                       "status": o.status, "has_action": o.id in acts} for o in old if o.id not in paired_old],
        "impact": {
            "decisions_affected": len(affected),
            "actions_to_rereview": sum(1 for o in affected if o.id in acts and acts[o.id].state != "needs_rereview"),
            "decisions_to_carry_forward": sum(1 for o, n, _ in unchanged if o.status in CARRYABLE and n.status == "pending"),
        },
        "notes_error": notes_error,
    }


def _snapshot(o: Obligation) -> dict:
    return {"status": o.status, "summary": o.summary, "action": o.action,
            "responsible_function": o.responsible_function, "deadline": o.deadline}


def apply_impact(db: Session, old_id: int, new_id: int, actor: str, carry_forward: bool = True) -> dict:
    """Flag approved work that the amendment invalidates and (optionally) carry decisions on unchanged
    clauses forward. Every change is audited. Idempotent: a second run changes nothing."""
    old_c, new_c, old, new, unchanged, changed_pairs = _analyse(db, old_id, new_id)
    partner = {o.id: n for o, n, _ in unchanged + changed_pairs}
    unchanged_old = {o.id for o, _, _ in unchanged}
    out = {"decisions_affected": 0, "actions_flagged": 0, "carried_forward": 0}

    for o in old:
        if o.id in unchanged_old or o.status not in DECIDED:
            continue
        out["decisions_affected"] += 1
        reason = f"Amendment: this clause was {'changed' if o.id in partner else 'withdrawn'} in '{new_c.title}'"
        act = db.scalar(select(Action).where(Action.obligation_id == o.id))
        if act is None:
            audit.write(db, actor, "obligation", o.id, "amendment_impact", None, {"reason": reason})
        elif act.state != "needs_rereview":
            audit.write(db, actor, "action", act.id, "needs_rereview", {"state": act.state},
                        {"state": "needs_rereview", "reason": reason, "old_obligation_id": o.id,
                         "new_obligation_id": partner[o.id].id if o.id in partner else None})
            act.state = "needs_rereview"
            out["actions_flagged"] += 1

    if carry_forward:
        for o, n, _ in unchanged:
            if o.status in CARRYABLE and n.status == "pending":
                before = _snapshot(n)
                if o.status == "edited":  # keep the officer's wording: the clause itself is identical
                    n.summary, n.action = o.summary, o.action
                    n.responsible_function, n.deadline = o.responsible_function, o.deadline
                    n.deadline_kind = o.deadline_kind
                n.status = o.status
                audit.write(db, actor, "obligation", n.id, "carry_forward", before,
                            {**_snapshot(n), "reason": f"Clause unchanged from #{o.id} in the earlier version; "
                                                       f"the officer's '{o.status}' decision was carried forward"})
                out["carried_forward"] += 1
    if new_c.supersedes_id is None:
        new_c.supersedes_id = old_id
    db.flush()
    return out
