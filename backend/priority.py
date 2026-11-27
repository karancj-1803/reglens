"""Priority score for the dashboard and deadline radar (stand-out feature S4).

score = severity weight x coverage weight x deadline urgency, scaled to 0-100.
It ranks findings so the Head of Compliance sees what to act on first; it never changes the
underlying severity or coverage.
"""
from datetime import date

SEVERITY_W = {"high": 3.0, "medium": 2.0, "low": 1.0}
COVERAGE_W = {"gap": 1.0, "partial": 0.6, "covered": 0.1}
MAX_RAW = 3.0 * 1.0 * 1.5  # high x gap x most urgent deadline
BANDS = [(80, "critical"), (55, "high"), (30, "medium"), (0, "low")]


def days_to_deadline(deadline: str | None, kind: str, today: date | None = None) -> int | None:
    if kind != "absolute" or not deadline:
        return None
    try:
        return (date.fromisoformat(deadline) - (today or date.today())).days
    except ValueError:
        return None


def urgency(days: int | None, kind: str) -> float:
    if days is not None:
        return 1.5 if days <= 30 else 1.25 if days <= 90 else 1.0
    return 1.1 if kind == "relative" else 1.0  # a relative deadline ("within 6 hours") is still time-bound


def priority(severity: str, coverage: str, deadline: str | None, kind: str,
             today: date | None = None) -> dict:
    days = days_to_deadline(deadline, kind, today)
    raw = SEVERITY_W.get(severity, 2.0) * COVERAGE_W.get(coverage, 1.0) * urgency(days, kind)
    score = round(min(100.0, raw / MAX_RAW * 100), 1)
    band = next(name for floor, name in BANDS if score >= floor)
    return {"score": score, "band": band, "days_to_deadline": days}
