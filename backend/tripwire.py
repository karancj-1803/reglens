"""Hallucination tripwire (stand-out feature S1): a live proof that a made-up clause is caught.

inject() adds a fabricated obligation that the "AI" reports with 95% certainty, then scores it with
the SAME verify_quote() and confidence() code real extractions use. Nothing is hard-coded as
"caught": the fake is caught because its quote genuinely does not exist in the document.
Synthetic rows are flagged is_synthetic so they never reach mapping, summaries or exports.
"""
from sqlalchemy import select
from sqlalchemy.orm import Session

import audit
from extract import classify_deadline
from models import Action, Circular, Mapping, Obligation
from verify import confidence, needs_careful_review, verify_quote

LLM_CERTAINTY = 0.95  # the point of the demo: the model sounded sure

# clause_id, fabricated quote, summary, action, function, deadline
FAKES = [
    ("Para 31(g)",
     "Regulated Entities shall migrate all customer data to quantum-resistant encryption by 31 March 2027, "
     "failing which the licence shall stand suspended.",
     "Migrate all customer data to quantum-resistant encryption", "Complete the quantum-resistant migration",
     "IT Security", "2027-03-31"),
    ("Para 18(c)",
     "Every regulated entity must report each phishing attempt in person to the Governor of the Reserve Bank "
     "within 30 minutes of detection.",
     "Report every phishing attempt to the Governor in person", "Report in person within 30 minutes",
     "CISO", "within 30 minutes of detection"),
    ("Chapter V > 44(a)",
     "The Board of every regulated entity shall be re-elected annually by customers holding deposits above "
     "ten thousand rupees.",
     "Hold annual Board elections by depositors", "Run an annual depositor vote on the Board",
     "Board of Directors", None),
]


def inject(db: Session, circ: Circular, actor: str) -> dict:
    n = db.query(Obligation).filter(Obligation.is_synthetic.is_(True)).count()
    clause, quote, summary, action, function, deadline = FAKES[n % len(FAKES)]
    pages = {p.page_no: p.text for p in circ.pages}
    cited = max(1, circ.page_count // 2)
    found = verify_quote(quote, pages, cited)  # the real check, over the whole document
    dl, kind = classify_deadline(deadline)
    ob = Obligation(
        circular_id=circ.id, summary=summary, action=action, responsible_function=function, deadline=dl,
        deadline_kind=kind, clause_id=clause, page=found.page or cited, source_quote=quote,
        llm_confidence=LLM_CERTAINTY, quote_match=found.score, map_similarity=0.0,
        confidence=confidence(LLM_CERTAINTY, found.score, 0.0), status="pending", is_synthetic=True)
    db.add(ob)
    db.flush()
    result = {"id": ob.id, "clause_id": clause, "source_quote": quote, "llm_confidence": LLM_CERTAINTY,
              "quote_match": found.score, "confidence": ob.confidence,
              "caught": needs_careful_review(ob.confidence)}
    audit.write(db, actor, "obligation", ob.id, "tripwire_inject", None, result)
    return result


def remove_all(db: Session, actor: str) -> int:
    """Delete every synthetic obligation (and anything hung off it). Real findings are never touched."""
    fakes = db.scalars(select(Obligation).where(Obligation.is_synthetic.is_(True))).all()
    for ob in fakes:
        audit.write(db, actor, "obligation", ob.id, "tripwire_remove",
                    {"status": ob.status, "clause_id": ob.clause_id}, None)
        db.query(Mapping).filter(Mapping.obligation_id == ob.id).delete()
        db.query(Action).filter(Action.obligation_id == ob.id).delete()
        db.delete(ob)
    db.flush()
    return len(fakes)
