"""Officer review gate (FR7, FR8): PATCH decisions, audit rows, role gate, highlighted page image."""
import json

import pymupdf
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import main
from models import Base, Circular, Mapping, Obligation

QUOTE = "report cyber incidents to CERT-In within six hours of detection"
PAGE_TEXT = f"4.2(b) Regulated entities shall {QUOTE}. More text so this is a realistic page."


@pytest.fixture()
def env(tmp_path):
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    Session = sessionmaker(bind=engine, expire_on_commit=False)

    pdf = tmp_path / "c.pdf"
    d = pymupdf.open()
    d.new_page().insert_textbox(pymupdf.Rect(50, 50, 550, 780), PAGE_TEXT, fontsize=11)
    d.save(pdf)
    d.close()

    with Session() as s:
        c = Circular(title="Test circular", regulator="RBI", file_path=str(pdf), page_count=1)
        s.add(c)
        s.flush()
        o = Obligation(circular_id=c.id, summary="Report incidents", action="Report", responsible_function="CISO",
                       deadline=None, clause_id="4.2(b)", page=1, source_quote=QUOTE, llm_confidence=0.9,
                       quote_match=1.0, confidence=0.76)
        s.add(o)
        s.flush()
        s.add(Mapping(obligation_id=o.id, coverage="gap", severity="high", reason="No control."))
        s.commit()
        oid = o.id

    def override():
        db = Session()
        try:
            yield db
            db.commit()
        finally:
            db.close()

    main.app.dependency_overrides[main.get_db] = override
    yield TestClient(main.app), oid
    main.app.dependency_overrides.clear()


def audit_rows(client, oid):
    return client.get("/audit", params={"entity": "obligation", "entity_id": oid}).json()


def test_approve_changes_status_and_writes_audit_row(env):
    client, oid = env
    r = client.patch(f"/obligations/{oid}", json={"decision": "approve"})
    assert r.status_code == 200 and r.json()["status"] == "approved"
    assert r.json()["ai_generated_pending_review"] is False
    (row,) = audit_rows(client, oid)
    assert row["action"] == "approve" and row["actor"] == "officer"
    assert json.loads(row["before"])["status"] == "pending" and json.loads(row["after"])["status"] == "approved"


def test_reject_records_reason(env):
    client, oid = env
    client.patch(f"/obligations/{oid}", json={"decision": "reject", "reason": "Not an obligation"})
    (row,) = audit_rows(client, oid)
    after = json.loads(row["after"])
    assert after["status"] == "rejected" and after["reason"] == "Not an obligation"


def test_edit_stores_before_and_after_and_reclassifies_deadline(env):
    client, oid = env
    r = client.patch(f"/obligations/{oid}", json={"decision": "edit", "summary": "Report incidents to CERT-In",
                                                  "deadline": "2026-12-31"})
    body = r.json()
    assert body["status"] == "edited" and body["summary"] == "Report incidents to CERT-In"
    assert body["deadline"] == "2026-12-31" and body["deadline_kind"] == "absolute"
    row = audit_rows(client, oid)[0]
    assert json.loads(row["before"])["summary"] == "Report incidents"
    assert json.loads(row["after"])["summary"] == "Report incidents to CERT-In"


def test_edit_with_no_change_or_empty_field_is_rejected(env):
    client, oid = env
    assert client.patch(f"/obligations/{oid}", json={"decision": "edit", "summary": "Report incidents"}).status_code == 400
    assert client.patch(f"/obligations/{oid}", json={"decision": "edit", "summary": "  "}).status_code == 400
    assert audit_rows(client, oid) == []  # failed edits leave no audit row and change nothing


def test_only_the_officer_can_decide(env):
    client, oid = env
    for role in ("control_owner", "head_of_compliance"):
        r = client.patch(f"/obligations/{oid}", json={"decision": "approve"}, headers={"X-Role": role})
        assert r.status_code == 403
    assert client.get(f"/obligations/{oid}").json()["status"] == "pending"
    assert audit_rows(client, oid) == []


def test_unknown_obligation_and_bad_decision(env):
    client, _ = env
    assert client.patch("/obligations/9999", json={"decision": "approve"}).status_code == 404
    assert client.patch("/obligations/1", json={"decision": "maybe"}).status_code == 422


def test_every_decision_keeps_the_audit_chain_valid(env):
    client, oid = env
    client.patch(f"/obligations/{oid}", json={"decision": "edit", "action": "Report within 6 hours"})
    client.patch(f"/obligations/{oid}", json={"decision": "approve"})
    client.patch(f"/obligations/{oid}", json={"decision": "reject"})
    assert len(audit_rows(client, oid)) == 3
    assert client.get("/audit/verify").json()["ok"] is True


def test_audit_filter_by_actor(env):
    client, oid = env
    client.patch(f"/obligations/{oid}", json={"decision": "approve"})
    assert len(client.get("/audit", params={"actor": "officer"}).json()) == 1
    assert client.get("/audit", params={"actor": "control_owner"}).json() == []


def test_obligation_detail_includes_circular_and_priority(env):
    client, oid = env
    body = client.get(f"/obligations/{oid}").json()
    assert body["circular"]["regulator"] == "RBI" and body["priority"]["band"] == "high"
    # The obligation's own action text must survive next to the drafted task (they once collided).
    assert body["action"] == "Report" and "drafted_action" in body


def test_page_image_is_a_png_with_the_quote_highlighted(env):
    client, oid = env
    r = client.get(f"/obligations/{oid}/page-image")
    assert r.status_code == 200 and r.headers["content-type"] == "image/png"
    assert r.content[:8] == b"\x89PNG\r\n\x1a\n"
    assert int(r.headers["x-highlight-count"]) >= 1


def test_page_image_404_for_missing_obligation(env):
    client, _ = env
    assert client.get("/obligations/9999/page-image").status_code == 404
