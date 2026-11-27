"""Quote verification and confidence scoring (PRD sections 3 FR3 and 7).

quote_match levels:
  1.0  verbatim, or identical apart from line breaks and spacing (PDF line wraps)
  0.5  found after normalising case, hyphenation, quotes, ligatures, or a >=95 fuzzy match
       (tolerates stray footnote digits and watermark words in PDF text)
  0.25 near-match (rapidfuzz partial ratio 90-95): likely a paraphrase, flagged
  0.0  not found anywhere in the document
"""
import re
import unicodedata
from dataclasses import dataclass

from rapidfuzz import fuzz

from config import LOW_CONFIDENCE_THRESHOLD, W_LLM, W_MAP, W_QUOTE

_QUOTES = str.maketrans({"‘": "'", "’": "'", "“": '"', "”": '"',
                         "–": "-", "—": "-", " ": " "})


def collapse_ws(text: str) -> str:
    """Whitespace-only normalisation. PDF line wraps make verbatim text differ only here."""
    return re.sub(r"\s+", " ", text).strip()


def normalise(text: str, join_hyphen: bool = True) -> str:
    t = unicodedata.normalize("NFKC", text).translate(_QUOTES)
    # A hyphen at a line end is either a soft break inside a word ("infor-\nmation") or a real
    # compound hyphen ("Board-\nlevel"). The caller tries both readings.
    t = re.sub(r"-\s*\n\s*", "" if join_hyphen else "-", t)
    return collapse_ws(t).lower()


_PAGE_NUMBER_LINE = re.compile(r"^[ \t]*\d{1,3}[ \t]*$", re.M)


def _across_break(pages: dict[int, str], p: int) -> str:
    """Page p followed by page p+1, with bare page-number lines (printed footers) removed, so a clause
    that continues across a page break can still be matched."""
    return _PAGE_NUMBER_LINE.sub("", pages[p]) + "\n" + _PAGE_NUMBER_LINE.sub("", pages[p + 1])


@dataclass
class QuoteResult:
    score: float
    page: int | None  # page where the quote was found, 1-based


def verify_quote(quote: str, pages: dict[int, str], cited_page: int) -> QuoteResult:
    """pages maps 1-based page number -> text. Search cited page, neighbours, then all."""
    if not quote or not quote.strip():
        return QuoteResult(0.0, None)
    order = [cited_page] + [p for p in (cited_page - 1, cited_page + 1) if p in pages]
    order += [p for p in sorted(pages) if p not in order]
    order = [p for p in order if p in pages]

    for p in order:
        if quote in pages[p]:
            return QuoteResult(1.0, p)
    cq = collapse_ws(quote)
    for p in order:  # identical text apart from line breaks and spacing: still verbatim
        if cq in collapse_ws(pages[p]):
            return QuoteResult(1.0, p)
    for p in order:  # a clause that runs across a page break, with the page number printed between
        if p + 1 in pages and cq in collapse_ws(_across_break(pages, p)):
            return QuoteResult(1.0, p)  # reported on the page where the clause starts
    nq = normalise(quote)
    for p in order:
        if nq and any(nq in normalise(pages[p], join) for join in (True, False)):
            return QuoteResult(0.5, p)
    for p in order:
        if nq and p + 1 in pages and any(nq in normalise(_across_break(pages, p), join) for join in (True, False)):
            return QuoteResult(0.5, p)
    # Near-matches. Stray footnote digits and watermark words inside the PDF text (e.g. "(ITSC)8.")
    # cause tiny differences, so a very close match is accepted at 0.5; a looser one is only 0.25.
    best = QuoteResult(0.0, None)
    for p in order:
        if len(nq) < 20:
            break
        texts = [pages[p]] + ([_across_break(pages, p)] if p + 1 in pages else [])
        ratio = max(fuzz.partial_ratio(nq, normalise(t)) for t in texts)
        score = 0.5 if ratio >= 95 else 0.25 if ratio >= 90 else 0.0
        if score > best.score:
            best = QuoteResult(score, p)
    return best


def confidence(llm_confidence: float, quote_match: float, map_similarity: float) -> float:
    clamp = lambda x: max(0.0, min(1.0, x))
    return round(W_LLM * clamp(llm_confidence) + W_QUOTE * clamp(quote_match)
                 + W_MAP * clamp(map_similarity), 4)


def needs_careful_review(score: float) -> bool:
    return score < LOW_CONFIDENCE_THRESHOLD
