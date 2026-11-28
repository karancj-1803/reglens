"""Gap 2: the remediation board. GET /actions lists tasks from approved findings; PATCH progresses them."""
import json
from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import main
from models import Action, Base, Circular, Mapping, Obligation

PAST = (date.today() - timedelta(days=5)).isoformat()
FUTURE = (date.today() + timedelta(days=30)).isoformat()


@pytest.fixture()
def env():
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    Session = sessionmaker(bind=engine, expire_on_commit=False)
    ids = {}
    with Session() as s:
        c = Circular(title="C", regulator="RBI", file_path="x.pdf", page_count=1)
        s.add(c)
        s.flush()

        def add(key, status="approved", owner="IT Security", due=None, state="open", synthetic=False):
            o = Obligation(circular_id=c.id, summary=f"Obligation {key}", clause_id=key, page=1, source_quote="q",
                           status=status, is_synthetic=synthetic)
            s.add(o)
            s.flush()
            s.add(Mapping(obligation_id=o.id, coverage="gap", severity="high"))
            a = Action(obligation_id=o.id, owner=owner, title=f"Task {key}", draft_update="d", due_date=due, state=state)
            s.add(a)
            s.flush()
            ids[key] = a.id

        add("future", due=FUTURE)
        add("overdue", due=PAST, owner="Operations")
        add("undated")
        add("done_late", due=PAST, state="done")
        add("pending", status="pending")
        add("rejected", status="rejected")
        add("demo", synthetic=True)
        add("rereview", state="needs_rereview")
        s.commit()

    def override():
        db = Session()
        try:
            yield db
            db.commit()
        finally:
            db.close()

    main.app.dependency_overrides[main.get_db] = override
    yield TestClient(main.app), ids
    main.app.dependency_overrides.clear()


def titles(rows):
    return [r["title"] for r in rows]


def test_board_lists_only_tasks_from_approved_or_edited_findings(env):
    client, _ = env
    got = set(titles(client.get("/actions").json()))
    assert got == {"Task future", "Task overdue", "Task undated", "Task done_late", "Task rereview"}


def test_overdue_first_then_by_due_date_and_done_is_never_overdue(env):
    client, _ = env
    rows = client.get("/actions").json()
    assert titles(rows)[0] == "Task overdue" and rows[0]["overdue"] is True
    by = {r["title"]: r for r in rows}
    assert by["Task done_late"]["overdue"] is False and by["Task future"]["overdue"] is False
    assert titles(rows).index("Task future") < titles(rows).index("Task undated")


def test_filters_by_owner_and_state_and_rejects_unknown_state(env):
    client, _ = env
    assert titles(client.get("/actions", params={"owner": "Operations"}).json()) == ["Task overdue"]
    assert titles(client.get("/actions", params={"state": "done"}).json()) == ["Task done_late"]
    assert client.get("/actions", params={"state": "bogus"}).status_code == 400


def test_progress_state_and_notes_are_saved_and_audited(env):
    client, ids = env
    r = client.patch(f"/actions/{ids['future']}", json={"state": "in_progress", "notes": "  Rolled out to staging  "})
    assert r.status_code == 200 and r.json()["state"] == "in_progress" and r.json()["notes"] == "Rolled out to staging"
    (row,) = client.get("/audit", params={"entity": "action", "entity_id": ids["future"]}).json()
    assert row["action"] == "update_action" and row["actor"] == "officer"
    assert json.loads(row["before"]) == {"state": "open", "notes": ""}
    assert json.loads(row["after"]) == {"state": "in_progress", "notes": "Rolled out to staging"}
    assert client.get("/audit/verify").json()["ok"] is True


def test_notes_only_update_and_clearing_notes(env):
    client, ids = env
    assert client.patch(f"/actions/{ids['future']}", json={"notes": "n"}).json()["state"] == "open"
    assert client.patch(f"/actions/{ids['future']}", json={"notes": ""}).json()["notes"] == ""


def test_no_change_and_invalid_state_are_rejected(env):
    client, ids = env
    assert client.patch(f"/actions/{ids['future']}", json={"state": "open"}).status_code == 400
    assert client.patch(f"/actions/{ids['future']}", json={}).status_code == 400
    assert client.patch(f"/actions/{ids['future']}", json={"state": "needs_rereview"}).status_code == 422
    assert client.get("/audit", params={"entity": "action"}).json() == []


def test_control_owner_may_update_but_head_of_compliance_may_not(env):
    client, ids = env
    ok = client.patch(f"/actions/{ids['future']}", json={"state": "done"}, headers={"X-Role": "control_owner"})
    assert ok.status_code == 200
    no = client.patch(f"/actions/{ids['undated']}", json={"state": "done"}, headers={"X-Role": "head_of_compliance"})
    assert no.status_code == 403


def test_only_the_officer_can_clear_a_rereview_flag(env):
    client, ids = env
    r = client.patch(f"/actions/{ids['rereview']}", json={"state": "open"}, headers={"X-Role": "control_owner"})
    assert r.status_code == 403
    # a control owner can still leave a note on it
    assert client.patch(f"/actions/{ids['rereview']}", json={"notes": "waiting"}, headers={"X-Role": "control_owner"}).status_code == 200
    assert client.patch(f"/actions/{ids['rereview']}", json={"state": "open"}).json()["state"] == "open"


def test_cannot_update_unknown_or_unapproved_actions(env):
    client, ids = env
    assert client.patch("/actions/9999", json={"state": "done"}).status_code == 404
    assert client.patch(f"/actions/{ids['pending']}", json={"state": "done"}).status_code == 409
    assert client.patch(f"/actions/{ids['rejected']}", json={"state": "done"}).status_code == 409
