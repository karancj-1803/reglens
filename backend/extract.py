"""Obligation extraction (LLM Task 1) with quote verification and confidence (FR2, FR3)."""
import re

import dateparser
from sqlalchemy import select
from sqlalchemy.orm import Session

import llm
from ingest import chunk_pages
from models import Circular, Obligation
from schemas import ExtractionResult
from verify import confidence, normalise, verify_quote

SYSTEM = """You are a regulatory analyst extracting binding obligations from an Indian financial \
regulator's circular. Rules:
- Use ONLY the text provided. If a clause is not in the text, do not include it.
- An obligation is something a regulated entity MUST or SHALL do (not recitals or definitions).
- source_quote must be copied EXACTLY, word for word, from the text (one or two sentences).
- clause_id must let a human find the clause. Use the number as printed with its parent heading \
when the number alone is ambiguous. Join the heading path with " > ", outermost first, e.g. \
"Para 4.2(b)" when fully numbered, or "6. IT Security Operations Team > 1. SOC" or \
"8. Human Resources" when the text is bullets under headings. Copy headings as printed; never \
invent a number. If nothing identifies the clause, use the nearest heading text.
- Merge sub-items (i), (ii), (iii) or bullets that complete ONE sentence into a single obligation \
and quote the lead sentence. Create separate obligations only for distinct actions.
- responsible_function: the role that must act, as a SHORT name from the document, e.g. "CISO", \
"Board of Directors", "IT Security Operations Team". When the duty falls on the institution as a \
whole (the text says RE, REs, Regulated Entity, Organization or Insurer), write exactly \
"Regulated Entity". Never write variants or add parenthetical expansions.
- page is the number in the nearest preceding [[PAGE n]] marker.
- deadline: an ISO date (YYYY-MM-DD) if the text gives a calendar date; otherwise the exact \
relative phrase (e.g. "within 6 hours of detection"); otherwise null.
- llm_confidence is your honest 0 to 1 certainty that this is a correctly read obligation.
Reply with ONLY JSON: {"obligations": [{"summary","action","responsible_function","deadline",\
"clause_id","page","source_quote","llm_confidence"}]}. If there are none, {"obligations": []}."""

_ISO = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def classify_deadline(raw: str | None) -> tuple[str | None, str]:
    """Returns (stored_value, kind) where kind is absolute | relative | none."""
    if not raw or not raw.strip():
        return None, "none"
    raw = raw.strip()
    if _ISO.match(raw):
        return raw, "absolute"
    parsed = dateparser.parse(raw, settings={"PREFER_DATES_FROM": "future", "STRICT_PARSING": True})
    if parsed and not re.search(r"\b(within|days?|hours?|weeks?|months?)\b", raw, re.I):
        return parsed.date().isoformat(), "absolute"
    return raw, "relative"


_PAGE_HEADER = re.compile(r"^\s*page\s+\d+(\s+of\s+\d+)?\s*(>|-|:)?\s*", re.I)


def clean_clause_id(clause_id: str) -> str:
    """Drop running page headers ("Page 15 > ...") that the LLM sometimes treats as a heading."""
    parts = [p.strip() for p in clause_id.split(">")]
    parts = [p for p in parts if p and not _PAGE_HEADER.fullmatch(p + " ")]
    cleaned = " > ".join(_PAGE_HEADER.sub("", p) for p in parts).strip()
    return cleaned or clause_id.strip()


def _key(clause_id: str, quote: str) -> tuple[str, str]:
    return clause_id.strip().lower(), normalise(quote)[:200]


def extract_circular(db: Session, circular: Circular, pages_per_chunk: int = 3,
                     first_page: int = 1, last_page: int | None = None) -> list[Obligation]:
    """Extract from pages first_page..last_page (inclusive). Quotes are still verified against
    the whole document, so a quote found just outside the range is not marked as missing."""
    pages = {p.page_no: p.text for p in circular.pages}
    window = [(n, t) for n, t in sorted(pages.items())
              if n >= first_page and (last_page is None or n <= last_page)]
    existing = {_key(o.clause_id, o.source_quote)
                for o in db.scalars(select(Obligation).where(Obligation.circular_id == circular.id))}
    created: list[Obligation] = []

    for first, last, text in chunk_pages(window, size=pages_per_chunk):
        prompt = f"Circular: {circular.title} ({circular.regulator})\nPages {first}-{last}:\n\n{text}"
        result = llm.complete_json("extract", SYSTEM, prompt, ExtractionResult)
        for item in result.obligations:
            item.clause_id = clean_clause_id(item.clause_id)
            key = _key(item.clause_id, item.source_quote)
            if key in existing:
                continue  # overlapping chunks report the same clause twice
            existing.add(key)
            q = verify_quote(item.source_quote, pages, item.page)
            deadline, kind = classify_deadline(item.deadline)
            ob = Obligation(
                circular_id=circular.id, summary=item.summary, action=item.action,
                responsible_function=item.responsible_function, deadline=deadline,
                deadline_kind=kind, clause_id=item.clause_id,
                page=q.page or item.page,  # trust where the quote was actually found
                source_quote=item.source_quote, llm_confidence=item.llm_confidence,
                quote_match=q.score, map_similarity=0.0,
                confidence=confidence(item.llm_confidence, q.score, 0.0),
            )
            db.add(ob)
            created.append(ob)
    db.flush()
    return created
