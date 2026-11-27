"""Anchored severity rating (PRD section 7: severity is a rule plus the LLM).

A separate LLM step from mapping, with a written rubric and an explicit target spread, because
asking for severity inside the mapping call made nearly everything High. The deterministic rules in
gaps.py are applied on top and can only raise the rating.
"""
import json

from sqlalchemy.orm import Session

import llm
from gaps import apply_severity_rules
from models import Mapping, Obligation
from schemas import SeverityBatch

SYSTEM = """You rate the regulatory severity of compliance findings for the compliance officer of \
an Indian bank or insurer. Severity is how serious it is for the company if this obligation stays \
unmet, given its coverage status.
- high: an unmet duty could draw direct supervisory action or a penalty, or harm customers or the \
institution's resilience. Examples: mandatory reporting to a regulator or the Board, Board and \
senior-management accountability, incident response and breach handling, security testing and \
audit duties, protection of customer data, business continuity and disaster recovery, anything with \
a fixed deadline.
- medium: a formal process, documentation, review or control-operation requirement whose lapse \
would be an audit observation but not immediate supervisory action.
- low: housekeeping or detail with limited exposure: scope or applicability statements, definitions, \
descriptions of a role's tasks, recommendations phrased "may" or "should consider".
Rules: coverage "covered" is always low. Coverage "partial" is usually one level below the same \
obligation as a full gap. Be discriminating: roughly one in five findings should be high, about \
half medium and the rest low. Use only the text provided.
Reply with ONLY JSON: {"ratings": [{"obligation_id", "severity"}]} with exactly one rating per finding."""


def rate(items: list[dict], batch_size: int = 8) -> dict[int, str]:
    """items: dicts with obligation_id, clause, obligation, quote, coverage, gap_reason, deadline."""
    out: dict[int, str] = {}
    for i in range(0, len(items), batch_size):
        batch = items[i:i + batch_size]
        wanted = {b["obligation_id"] for b in batch}
        for _ in range(2):  # second pass retries anything the model skipped
            todo = [b for b in batch if b["obligation_id"] not in out]
            if not todo:
                break
            res = llm.complete_json("severity", SYSTEM, "Rate these findings:\n" + json.dumps(todo, indent=1),
                                    SeverityBatch)
            out.update({r.obligation_id: r.severity for r in res.ratings if r.obligation_id in wanted})
    return out


def rate_mappings(db: Session, pairs: list[tuple[Obligation, Mapping]],
                  fallback: dict[int, str] | None = None) -> dict[str, int]:
    """Set Mapping.severity from the rubric rating plus the deterministic rules.
    `fallback` supplies a base severity for anything the rater skipped."""
    fallback = fallback or {}
    items = [{"obligation_id": o.id, "clause": o.clause_id, "obligation": o.summary, "quote": o.source_quote,
              "coverage": m.coverage, "gap_reason": m.reason, "deadline": o.deadline} for o, m in pairs]
    rated = rate(items)
    stats = {"rated": 0, "fallback": 0}
    for o, m in pairs:
        base = rated.get(o.id)
        stats["rated" if base else "fallback"] += 1
        base = base or fallback.get(o.id) or "medium"
        m.severity = apply_severity_rules(base, m.control_id is not None, o.deadline, o.deadline_kind)
    db.flush()
    return stats
