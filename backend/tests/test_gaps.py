from datetime import date

from gaps import apply_severity_rules, enforce_coverage

TODAY = date(2026, 11, 27)
CTRL = "Annual VAPT. Internal team runs vulnerability assessment and penetration test once a year."


def test_no_matching_control_sets_a_medium_floor_without_double_counting():
    assert apply_severity_rules("low", False, None, "none", TODAY) == "medium"
    assert apply_severity_rules("medium", False, None, "none", TODAY) == "medium"  # not raised again
    assert apply_severity_rules("high", False, None, "none", TODAY) == "high"


def test_no_control_and_near_deadline_stack():
    assert apply_severity_rules("low", False, "2026-12-20", "absolute", TODAY) == "high"


def test_deadline_within_30_days_raises_one_level():
    assert apply_severity_rules("low", True, "2026-12-20", "absolute", TODAY) == "medium"
    assert apply_severity_rules("medium", True, "2026-12-20", "absolute", TODAY) == "high"


def test_overdue_deadline_raises():
    assert apply_severity_rules("low", True, "2026-01-01", "absolute", TODAY) == "medium"


def test_far_deadline_and_relative_deadline_do_not_raise():
    assert apply_severity_rules("low", True, "2027-12-31", "absolute", TODAY) == "low"
    assert apply_severity_rules("low", True, "within 6 hours of detection", "relative", TODAY) == "low"


def test_rules_never_lower_severity():
    assert apply_severity_rules("high", True, "2030-01-01", "absolute", TODAY) == "high"


def test_unknown_llm_severity_defaults_to_medium():
    assert apply_severity_rules("critical", True, None, "none", TODAY) == "medium"


def test_unmatched_is_always_gap():
    assert enforce_coverage("covered", False, "anything", "")[0] == "gap"
    assert enforce_coverage("partial", False, "anything", "")[0] == "gap"


def test_covered_without_real_quote_is_downgraded():
    cov, reason = enforce_coverage("covered", True, "The control fully addresses this.", CTRL)
    assert cov == "partial" and "Downgraded" in reason


def test_covered_with_fabricated_quote_is_downgraded():
    cov, _ = enforce_coverage("covered", True, 'Control says "tests every six months by an external auditor".', CTRL)
    assert cov == "partial"


def test_covered_with_verified_quote_stays_covered():
    reason = 'Control states "runs vulnerability assessment and penetration test once a year".'
    assert enforce_coverage("covered", True, reason, CTRL) == ("covered", reason)


def test_partial_and_gap_pass_through_when_matched():
    assert enforce_coverage("partial", True, "x", CTRL)[0] == "partial"
    assert enforce_coverage("gap", True, "x", CTRL)[0] == "gap"
