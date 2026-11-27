from datetime import date

from priority import priority

TODAY = date(2026, 11, 27)


def p(sev, cov, deadline=None, kind="none"):
    return priority(sev, cov, deadline, kind, TODAY)


def test_high_gap_without_deadline_is_high_band():
    r = p("high", "gap")
    assert r["score"] == 66.7 and r["band"] == "high" and r["days_to_deadline"] is None


def test_deadline_within_30_days_makes_it_critical():
    r = p("high", "gap", "2026-12-20", "absolute")
    assert r["score"] == 100.0 and r["band"] == "critical" and r["days_to_deadline"] == 23


def test_overdue_counts_as_urgent():
    r = p("high", "gap", "2026-01-01", "absolute")
    assert r["band"] == "critical" and r["days_to_deadline"] < 0


def test_deadline_within_90_days_is_a_smaller_boost():
    assert p("high", "gap", "2027-01-31", "absolute")["score"] == 83.3


def test_relative_deadline_gets_a_small_boost():
    assert p("medium", "gap", "within 6 hours", "relative")["score"] > p("medium", "gap")["score"]


def test_coverage_orders_priority():
    assert p("high", "gap")["score"] > p("high", "partial")["score"] > p("high", "covered")["score"]


def test_covered_findings_are_low_priority_even_if_high_severity():
    assert p("high", "covered")["band"] == "low"


def test_severity_orders_priority():
    assert p("high", "gap")["score"] > p("medium", "gap")["score"] > p("low", "gap")["score"]


def test_score_is_capped_at_100_and_unknown_values_are_safe():
    assert p("high", "gap", "2026-11-30", "absolute")["score"] <= 100
    assert 0 <= p("weird", "weird")["score"] <= 100
    assert p("high", "gap", "not-a-date", "absolute")["days_to_deadline"] is None
