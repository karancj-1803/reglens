"""DPDP personal-data scanner (FR13) against the bundled synthetic sample database."""
import json

import pytest
from fastapi.testclient import TestClient

import dpdp_scanner as d
import main


@pytest.fixture(scope="module")
def result():
    return d.scan()


def by_col(result):
    return {(f["table_name"], f["column_name"]): f for f in result["findings"]}


def test_sensitive_columns_are_detected_with_the_right_category(result):
    got = {k: v["dpdp_category"] for k, v in by_col(result).items()}
    assert got[("customers", "aadhaar_number")] == "Aadhaar"
    assert got[("customers", "pan")] == "PAN"
    assert got[("customers", "mobile")] == "Phone"
    assert got[("customers", "email")] == "Email"
    assert got[("customers", "date_of_birth")] == "Date of birth"
    assert got[("employees", "bank_account_no")] == "Bank account"
    assert got[("payment_methods", "card_number")] == "Payment card"
    assert got[("health_claims", "blood_group")] == "Health"
    assert got[("health_claims", "diagnosis")] == "Health"
    assert got[("biometric_enrolments", "fingerprint_template")] == "Biometric"


def test_benign_columns_are_not_flagged(result):
    flagged = by_col(result)
    for key in [("employees", "department"), ("customers", "kyc_status"), ("customers", "created_at"),
                ("system_events", "event_type"), ("system_events", "status"), ("system_events", "source_system"),
                ("customers", "customer_id"), ("employees", "joined_on")]:
        assert key not in flagged
    ignored = {(i["table_name"], i["column_name"]) for i in result["ignored"]}
    assert ("employees", "department") in ignored
    assert all(i["recommended_action"].startswith("Ignore") for i in result["ignored"])
    assert not any(t == "system_events" for t, _ in flagged)


def test_values_alone_can_flag_a_column_with_an_uninformative_name(result):
    f = by_col(result)[("employees", "contact_ref")]  # holds phone numbers, named nothing helpful
    assert f["dpdp_category"] == "Phone" and "sampled values" in f["match_reason"]
    assert f["confidence"] >= 0.8


def test_personal_data_hidden_in_free_text_is_found(result):
    f = by_col(result)[("customers", "support_notes")]
    assert "free text" in f["dpdp_category"] and f["risk"] == "medium"


def test_every_finding_has_the_documented_fields_and_sane_values(result):
    for f in result["findings"]:
        assert {"table_name", "column_name", "dpdp_category", "confidence", "match_reason", "recommended_action"} <= set(f)
        assert 0.5 <= f["confidence"] <= 1.0
        assert f["risk"] in {"high", "medium", "low"} and f["recommended_action"] and f["match_reason"]
    assert by_col(result)[("customers", "aadhaar_number")]["confidence"] > by_col(result)[("customers", "gender")]["confidence"]


def test_summary_counts_add_up(result):
    s = result["summary"]
    assert s["columns_scanned"] == len(result["findings"]) + len(result["ignored"])
    assert s["flagged_columns"] == len(result["findings"]) == sum(s["by_category"].values())
    assert s["high_risk"] == sum(f["risk"] == "high" for f in result["findings"]) >= 5
    assert s["tables_scanned"] == 6 and s["rows_sampled"] > 0


def test_no_raw_values_leave_the_scanner(result):
    con = d.load_sample()
    leaked = []
    for table, col in [("customers", "aadhaar_number"), ("customers", "email"), ("customers", "mobile"),
                       ("customers", "pan"), ("payment_methods", "card_number"), ("employees", "bank_account_no")]:
        for (v,) in con.execute(f'SELECT "{col}" FROM "{table}"'):
            if str(v) in json.dumps(result):
                leaked.append(v)
    assert leaked == []


def test_table_filter_and_unknown_table():
    r = d.scan(["system_events"])
    assert r["findings"] == [] and r["summary"]["tables_scanned"] == 1
    assert {f["table_name"] for f in d.scan(["customers"])["findings"]} == {"customers"}
    with pytest.raises(ValueError):
        d.scan(["no_such_table"])


def test_format_checks():
    con = d.load_sample()
    good = con.execute("SELECT aadhaar_number FROM customers").fetchone()[0]
    bad = good[:-1] + str((int(good[-1]) + 1) % 10)
    assert d.is_aadhaar(good) and not d.is_aadhaar(bad)  # a wrong check digit fails Verhoeff
    assert d.is_aadhaar("1234 5678 9012") is False  # cannot start with 0 or 1
    assert all(d.is_aadhaar(v) for (v,) in con.execute("SELECT aadhaar_number FROM customers"))
    assert all(d.is_card(v) for (v,) in con.execute("SELECT card_number FROM payment_methods"))
    assert d.is_card("4111 1111 1111 1112") is False  # bad Luhn
    assert d.is_pan("ABCPE1234F") and not d.is_pan("ABCDE12345")
    assert d.is_phone("+91 98765 43210") and not d.is_phone("12345")
    assert d.is_email("a.b@example.in") and not d.is_email("not-an-email")


def test_endpoints():
    c = TestClient(main.app)
    sample = c.get("/dpdp-scan/sample").json()
    assert {t["name"] for t in sample["tables"]} >= {"customers", "employees", "system_events"}
    r = c.post("/dpdp-scan", json={})
    assert r.status_code == 200 and r.json()["summary"]["flagged_columns"] > 0
    assert c.post("/dpdp-scan", json={"tables": ["customers"]}).json()["summary"]["tables_scanned"] == 1
    assert c.post("/dpdp-scan", json={"tables": ["nope"]}).status_code == 422
