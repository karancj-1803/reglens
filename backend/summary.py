"""Plain-language change summary per circular (FR10), grounded in the extracted obligations.

The model sees only the extracted obligations (each with a clause ID) and must cite clause IDs from
that list. Citations that are not in the list are dropped, so a summary point never points at a
clause that does not exist.
"""
import json

from sqlalchemy import select
from sqlalchemy.orm import Session

import llm
from models import Circular, Obligation
from schemas import SummaryResult

SYSTEM = """You write a plain-language change summary of a regulatory circular for a busy \
compliance head, using ONLY the list of extracted obligations you are given.
Write 3 to 5 bullet points covering the most important duties and who owns them. Each point is one \
or two sentences with no jargon, and cites 1 to 3 clause_ids copied EXACTLY from the list.
Reply with ONLY JSON: {"points": [{"text": "...", "clauses": ["<clause_id>", ...]}]}."""

MAX_OBLIGATIONS = 200


def summarise(db: Session, circ: Circular) -> list[dict]:
    obs = db.scalars(select(Obligation).where(Obligation.circular_id == circ.id, Obligation.status != "rejected",
                                              Obligation.is_synthetic.is_(False))
                     .order_by(Obligation.id).limit(MAX_OBLIGATIONS)).all()
    if not obs:
        raise ValueError("No obligations to summarise. Run extraction first.")
    valid = {o.clause_id for o in obs}
    payload = [{"clause_id": o.clause_id, "obligation": o.summary, "owner": o.responsible_function,
                "deadline": o.deadline} for o in obs]
    prompt = f"Circular: {circ.title} ({circ.regulator})\nObligations:\n" + json.dumps(payload, indent=1)
    result = llm.complete_json("summary", SYSTEM, prompt, SummaryResult)
    points = []
    for p in result.points[:5]:
        cited = [c for c in p.clauses if c in valid]
        if p.text.strip() and cited:  # an uncited point cannot be checked, so it is not shown
            points.append({"text": p.text.strip(), "clauses": cited})
    circ.summary = json.dumps(points)
    db.flush()
    return points
