"""Deterministic gap-analysis rules (PRD section 7: severity is a rule plus the LLM)."""
from datetime import date

from verify import normalise

LEVELS = ["low", "medium", "high"]
DEADLINE_WINDOW_DAYS = 30


def apply_severity_rules(llm_severity: str, matched: bool, deadline: str | None,
                         deadline_kind: str, today: date | None = None) -> str:
    """No matching control sets a floor of Medium; an absolute deadline within 30 days (or already
    past) raises severity one level. The rules only raise the rating, never lower it.
    The floor is deliberately not a further +1: the rater has already seen the coverage status, so
    raising a rated gap again double-counted it and pushed nearly every gap to High."""
    today = today or date.today()
    level = LEVELS.index(llm_severity) if llm_severity in LEVELS else 1
    if not matched:
        level = max(level, 1)
    if deadline_kind == "absolute" and deadline:
        try:
            if (date.fromisoformat(deadline) - today).days <= DEADLINE_WINDOW_DAYS:
                level = min(level + 1, 2)
        except ValueError:
            pass
    return LEVELS[level]


def quoted_fragments(reason: str) -> list[str]:
    import re
    return [m for m in re.findall(r'"([^"]{8,})"', reason or "")]


def enforce_coverage(coverage: str, matched: bool, reason: str, control_text: str) -> tuple[str, str]:
    """Guardrails on the LLM verdict. Returns (coverage, reason).
    - No matched control can never be covered or partial.
    - 'Covered' must quote control text that really exists; otherwise it is downgraded to Partial."""
    if not matched:
        return "gap", reason
    if coverage == "covered":
        ctext = normalise(control_text)
        if not any(normalise(f) in ctext for f in quoted_fragments(reason)):
            return "partial", (reason + " [Downgraded from Covered: reason did not quote the control text.]").strip()
    return coverage, reason
