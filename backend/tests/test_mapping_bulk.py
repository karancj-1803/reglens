"""Gap 3 (officer overrides the AI's mapping) and Gap 5 (bulk approval of routine findings)."""
import json

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import main
from models import Base, Circular, Control, Mapping, Obligation, Policy


def _ob(s, cid, n, conf=0.95, qm=1.0, coverage="covered", synthetic=False, status="pending"):
    o = Obligation(circular_id=cid, summary=f"Obligation {n}", clause_id=f"{n}", page=1, source_quote="q",
                   quote_match=qm, confidence=conf, is_synthetic=synthetic, status=status)
    s.add(o)
    s.flush()
    s.add(Mapping(obligation_id=o.id, control_id=1 if coverage != "gap" else None, coverage=coverage, severity="medium"))
    return o.id


@pytest.fixture()
def env():
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    Session = sessionmaker(bind=engine, expire_on_commit=False)
    ids = {}
    with Session() as s:
        p = Policy(title="P", section="IS-1", text="t")
        s.add(p)
        s.flush()
        s.add_all([Control(name="Control A", description="a", owner="IT", policy_id=p.id),
                   Control(name="Control B", description="b", owner="Ops", policy_id=None)])
        c = Circular(title="C", regulator="RBI", file_path="x.pdf", page_count=1)
        s.add(c)
        s.flush()
        ids["circ"] = c.id
        ids["routine"] = [_ob(s, c.id, 1), _ob(s, c.id, 2)]
        ids["low_conf"] = _ob(s, c.id, 3, conf=0.85)
        ids["fuzzy_quote"] = _ob(s, c.id, 4, qm=0.8)
        ids["partial"] = _ob(s, c.id, 5, coverage="partial")
        ids["demo"] = _ob(s, c.id, 6, synthetic=True)
        ids["decided"] = _ob(s, c.id, 7, status="approved")
        s.commit()

    def override():
        db = Session()
        try:
            yield db
            db.commit()
        finally:
            db.close()

    main.app.dependency_overrides[main.get_db] = override
    ids["session"] = Session
    yield TestClient(main.app), ids
    main.app.dependency_overrides.clear()


def audit_rows(client, oid):
    return client.get("/audit", params={"entity": "obligation", "entity_id": oid}).json()


# ---------------- Gap 3: mapping overrides ----------------

def test_officer_can_remap_control_and_it_is_audited(env):
    client, ids = env
    oid = ids["routine"][0]
    r = client.patch(f"/obligations/{oid}", json={"decision": "edit", "control_id": 2})
    assert r.status_code == 200
    m = r.json()["mapping"]
    assert m["control"]["id"] == 2 and m["overridden"] is True and r.json()["status"] == "edited"
    assert m["policy"] is None  # Control B has no policy: the mapping's policy follows the control
    row = audit_rows(client, oid)[0]
    assert json.loads(row["before"])["mapping"]["control_id"] == 1
    assert json.loads(row["after"])["mapping"]["control_id"] == 2


def test_coverage_and_severity_can_be_overridden_and_priority_follows(env):
    client, ids = env
    oid = ids["routine"][0]
    before = client.get(f"/obligations/{oid}").json()["priority"]["score"]
    r = client.patch(f"/obligations/{oid}", json={"decision": "edit", "coverage": "partial", "severity": "high"})
    body = r.json()
    assert body["mapping"]["coverage"] == "partial" and body["mapping"]["severity"] == "high"
    assert body["priority"]["score"] > before  # priority is recomputed from the overridden mapping


def test_gap_with_explicit_null_control_clears_it(env):
    client, ids = env
    oid = ids["routine"][0]
    r = client.patch(f"/obligations/{oid}", json={"decision": "edit", "control_id": None, "coverage": "gap"})
    assert r.status_code == 200 and r.json()["mapping"]["control"] is None


def test_covered_or_partial_without_a_control_is_rejected(env):
    client, ids = env
    oid = ids["routine"][0]
    r = client.patch(f"/obligations/{oid}", json={"decision": "edit", "control_id": None})
    assert r.status_code == 400  # still "covered", but no control left
    assert client.patch(f"/obligations/{oid}", json={"decision": "edit", "control_id": 99}).status_code == 400
    assert audit_rows(client, oid) == []
    assert client.get(f"/obligations/{oid}").json()["mapping"]["overridden"] is False


def test_override_to_the_same_values_changes_nothing(env):
    client, ids = env
    oid = ids["routine"][0]
    assert client.patch(f"/obligations/{oid}", json={"decision": "edit", "control_id": 1, "coverage": "covered"}).status_code == 400


def test_failed_text_edit_does_not_leave_a_half_applied_override(env):
    client, ids = env
    oid = ids["routine"][0]
    r = client.patch(f"/obligations/{oid}", json={"decision": "edit", "control_id": 2, "summary": "  "})
    assert r.status_code == 400
    assert audit_rows(client, oid) == []
    assert client.get(f"/obligations/{oid}").json()["mapping"]["control"]["id"] == 1


def test_unanalysed_finding_cannot_be_remapped(env):
    client, ids = env
    with ids["session"]() as s:
        o = Obligation(circular_id=ids["circ"], summary="x", clause_id="9", page=1, source_quote="q")
        s.add(o)
        s.commit()
        oid = o.id
    assert client.patch(f"/obligations/{oid}", json={"decision": "edit", "coverage": "gap"}).status_code == 400


def test_non_officer_cannot_override(env):
    client, ids = env
    r = client.patch(f"/obligations/{ids['routine'][0]}", json={"decision": "edit", "control_id": 2},
                     headers={"X-Role": "control_owner"})
    assert r.status_code == 403


def test_controls_list(env):
    client, _ = env
    rows = client.get("/controls").json()
    assert [c["name"] for c in rows] == ["Control A", "Control B"] and rows[0]["policy"] == "IS-1"


# ---------------- Gap 5: bulk approve ----------------

def test_preview_lists_only_routine_findings_and_writes_nothing(env):
    client, ids = env
    r = client.post("/obligations/bulk-review", json={}).json()
    assert r["eligible"] == 2 and r["approved"] == 0 and r["threshold"] == 0.9
    assert {s["id"] for s in r["sample"]} == set(ids["routine"])
    assert all(audit_rows(client, i) == [] for i in ids["routine"])
    assert all(client.get(f"/obligations/{i}").json()["status"] == "pending" for i in ids["routine"])


def test_confirm_approves_with_one_audit_row_each_and_keeps_chain_valid(env):
    client, ids = env
    r = client.post("/obligations/bulk-review", json={"confirm": True, "expected_count": 2}).json()
    assert r["approved"] == 2
    for oid in ids["routine"]:
        assert client.get(f"/obligations/{oid}").json()["status"] == "approved"
        (row,) = audit_rows(client, oid)
        after = json.loads(row["after"])
        assert row["action"] == "approve" and after["bulk"] is True and "Bulk approve" in after["reason"]
    for key in ("low_conf", "fuzzy_quote", "partial", "demo"):
        assert client.get(f"/obligations/{ids[key]}").json()["status"] == "pending"
    assert client.get("/audit/verify").json()["ok"] is True


def test_confirm_needs_the_previewed_count(env):
    client, _ = env
    assert client.post("/obligations/bulk-review", json={"confirm": True}).status_code == 409
    assert client.post("/obligations/bulk-review", json={"confirm": True, "expected_count": 5}).status_code == 409


def test_threshold_can_be_raised_never_lowered(env):
    client, _ = env
    assert client.post("/obligations/bulk-review", json={"min_confidence": 0.99}).json()["eligible"] == 0
    r = client.post("/obligations/bulk-review", json={"min_confidence": 0.1}).json()
    assert r["threshold"] == 0.9 and r["eligible"] == 2  # the 0.85 finding stays out


def test_bulk_is_officer_only_and_scoped_to_a_known_circular(env):
    client, _ = env
    assert client.post("/obligations/bulk-review", json={"confirm": True, "expected_count": 2},
                       headers={"X-Role": "head_of_compliance"}).status_code == 403
    assert client.post("/obligations/bulk-review", json={"circular_id": 999}).status_code == 404
