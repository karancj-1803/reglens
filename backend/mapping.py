"""Map obligations to controls and analyse gaps (PRD Tasks 2 and 3, FR4 and FR5).

Retrieval is by embedding similarity (top 3 controls). The LLM then picks the best candidate or
none, and labels Covered / Partial / Gap in the same call. Several obligations share a call to stay
inside free-tier rate limits. Rules in gaps.py can only raise severity or downgrade coverage.
"""
import json

from sqlalchemy import select
from sqlalchemy.orm import Session

import embed
import llm
import registers
from gaps import apply_severity_rules, enforce_coverage
from models import Circular, Control, Mapping, Obligation, Policy
from schemas import MapGapBatch, MapGapItem
from severity import rate_mappings
from verify import confidence

SYSTEM = """You are a compliance analyst at a regulated Indian financial institution. For each \
obligation you receive up to 3 candidate controls from the company's control register, each with \
the policy section it implements. Decide:
- best_control_id: the candidate that best addresses the obligation, or null if none really does.
- coverage: "covered" = the control text satisfies EVERY element of the obligation, including any \
frequency, deadline, approver or reporting recipient; "partial" = it addresses the topic but misses \
an element (for example annual testing when six-monthly is required, or internal escalation when \
regulator reporting is required); "gap" = no candidate addresses it.
- severity: "high", "medium" or "low" by regulatory and penalty exposure if left unaddressed.
- reason: ONE sentence. For covered or partial it MUST quote, in double quotes and word for word, \
the control or policy text you relied on; for partial also say what is missing.
Use only the text provided. Reply with ONLY JSON: {"results": [{"obligation_id", \
"best_control_id", "coverage", "severity", "reason"}]} with exactly one result per obligation."""


def _control_text(c: Control, p: Policy | None) -> str:
    base = f"{c.name}. {c.description}"
    return f"{base} {p.section}: {p.text}" if p else base


def _call(items: list[dict]) -> dict[int, MapGapItem]:
    wanted = {i["obligation_id"] for i in items}
    prompt = "Analyse these obligations:\n" + json.dumps(items, indent=1)
    res = llm.complete_json("mapgap", SYSTEM, prompt, MapGapBatch)
    return {r.obligation_id: r for r in res.results if r.obligation_id in wanted}


def map_and_gap(db: Session, circular_id: int, batch_size: int = 6, top_k: int = 3,
                limit: int | None = None) -> dict:
    circ = db.get(Circular, circular_id)
    scope = registers.scope_for(db, circ.owner_id if circ else None)  # the circular owner's register, else the sample
    controls = registers.controls(db, scope)
    policies = {p.id: p for p in registers.policies(db, scope)}
    if not controls:
        raise ValueError("No controls loaded. Add controls on the Register screen first.")
    done = select(Mapping.obligation_id)
    q = (select(Obligation).where(Obligation.circular_id == circular_id,
                                  Obligation.status != "rejected", Obligation.is_synthetic.is_(False),
                                  Obligation.id.not_in(done))
         .order_by(Obligation.id))
    obligations = db.scalars(q.limit(limit) if limit else q).all()
    stats = {"analysed": 0, "covered": 0, "partial": 0, "gap": 0, "unanalysed": 0, "embedding_backend": None}
    if not obligations:
        return stats

    ctexts = [_control_text(c, policies.get(c.policy_id)) for c in controls]
    sims, stats["embedding_backend"] = embed.similarity(
        [f"{o.summary}. {o.source_quote}" for o in obligations], ctexts)

    cand: dict[int, list[tuple[Control, float]]] = {}
    items: list[dict] = []
    for row, o in enumerate(obligations):
        top = sorted(range(len(controls)), key=lambda j: -sims[row, j])[:top_k]
        cand[o.id] = [(controls[j], float(sims[row, j])) for j in top]
        items.append({
            "obligation_id": o.id, "clause": o.clause_id, "obligation": o.summary,
            "quote": o.source_quote, "deadline": o.deadline,
            "candidates": [{"control_id": c.id, "name": c.name, "description": c.description,
                            "policy_section": policies[c.policy_id].section if c.policy_id in policies else None,
                            "policy_text": policies[c.policy_id].text if c.policy_id in policies else None,
                            "similarity": round(s, 3)} for c, s in cand[o.id]]})

    results: dict[int, MapGapItem] = {}
    for i in range(0, len(items), batch_size):
        batch = items[i:i + batch_size]
        got = _call(batch)
        missing = [b for b in batch if b["obligation_id"] not in got]
        if missing:  # one retry for anything the model skipped
            got.update(_call(missing))
        results.update(got)

    pairs: list[tuple[Obligation, Mapping]] = []
    fallback: dict[int, str] = {}
    for o in obligations:
        item = results.get(o.id)
        candidates = {c.id: (c, s) for c, s in cand[o.id]}
        if item is None:
            m = Mapping(obligation_id=o.id, coverage="gap", similarity=0.0,
                        severity=apply_severity_rules("medium", False, o.deadline, o.deadline_kind),
                        reason="LLM returned no analysis for this obligation. Needs manual review.")
            stats["unanalysed"] += 1
        else:
            matched = item.best_control_id in candidates
            control, sim = candidates[item.best_control_id] if matched else (None, 0.0)
            ctext = _control_text(control, policies.get(control.policy_id)) if control else ""
            coverage, reason = enforce_coverage(item.coverage, matched, item.reason, ctext)
            m = Mapping(obligation_id=o.id, control_id=control.id if control else None,
                        policy_id=control.policy_id if control else None, similarity=round(sim, 4),
                        coverage=coverage, reason=reason,
                        severity=apply_severity_rules(item.severity, matched, o.deadline, o.deadline_kind))
        db.add(m)
        pairs.append((o, m))
        fallback[o.id] = item.severity if item else "medium"
        # A confident "no control fits" is not low confidence in the finding itself, so unmatched
        # obligations use their best candidate's similarity rather than 0 (Mapping.similarity stays 0).
        o.map_similarity = m.similarity or (max(s for _, s in cand[o.id]) if item is not None else 0.0)
        o.confidence = confidence(o.llm_confidence, o.quote_match, o.map_similarity)
        stats["analysed"] += 1
        stats[m.coverage] += 1
    db.flush()
    stats["severity"] = rate_mappings(db, pairs, fallback)  # anchored rubric + deterministic rules
    return stats
