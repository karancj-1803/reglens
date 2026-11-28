"""Gap 1: per-user policy and control registers. Everyone starts on the shared sample; a user's own register is
private to them, drives their analysis and chatbot, and is audited."""
import io
import json

import pandas as pd
import pymupdf
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import audit
import auth
import config
import main
import registers
from models import Action, Base, Circular, Control, Mapping, Obligation, Policy

PW = "longenough1"


def pdf_bytes():
    d = pymupdf.open()
    d.new_page().insert_textbox(pymupdf.Rect(50, 50, 550, 780), "4.2 Entities shall report incidents. " * 12, fontsize=11)
    return d.tobytes()


@pytest.fixture()
def env(monkeypatch, tmp_path):
    monkeypatch.setattr(config, "AUTH_REQUIRED", True)
    monkeypatch.setattr(config, "AUTH_SECRET", "test-secret")
    monkeypatch.setattr(config, "DEMO_TOOLS", True)
    monkeypatch.setattr(config, "CIRCULARS_DIR", tmp_path)
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    Session = sessionmaker(bind=engine, expire_on_commit=False)
    with Session() as s:
        for email, name, role in [("alice@example.com", "Alice", "officer"), ("bob@example.com", "Bob", "officer"),
                                  ("head@example.com", "Head", "head_of_compliance")]:
            auth.create_user(s, email, name, role, PW)
        p1 = Policy(title="Sample Security Policy", section="S-1 Access", text="Privileged access needs MFA.")
        p2 = Policy(title="Sample Incident Policy", section="S-2 Incidents", text="Escalate incidents within 4 hours.")
        s.add_all([p1, p2])
        s.flush()
        s.add_all([Control(name="Sample MFA", description="MFA on admin accounts", owner="IT", policy_id=p1.id),
                   Control(name="Sample escalation", description="Escalate to CISO", owner="IT", policy_id=p2.id)])
        s.commit()

    def override():
        db = Session()
        try:
            yield db
            db.commit()
        finally:
            db.close()

    main.app.dependency_overrides[main.get_db] = override
    client = TestClient(main.app)

    def token(email):
        r = client.post("/auth/login", json={"email": email, "password": PW})
        return {"Authorization": f"Bearer {r.json()['token']}"}

    yield client, token, Session
    main.app.dependency_overrides.clear()


def add_control(client, h, name="My control", **kw):
    body = {"name": name, "description": "Does a thing", "owner": "Ops", **kw}
    return client.post("/register/controls", json=body, headers=h)


def csv_file(text, name="controls.csv"):
    return {"file": (name, text.encode(), "text/csv")}


# ---------------------------------------------------------------- scoping

def test_everyone_starts_on_the_shared_sample(env):
    client, token, _ = env
    for who in ("alice@example.com", "bob@example.com"):
        r = client.get("/register", headers=token(who)).json()
        assert r["using"] == "sample" and len(r["policies"]) == 2 and len(r["controls"]) == 2
    assert client.get("/policy-chat/policies", headers=token("alice@example.com")).json()["policies"] == \
        ["Sample Security Policy", "Sample Incident Policy"]


def test_first_entry_starts_a_private_register(env):
    client, token, _ = env
    alice, bob = token("alice@example.com"), token("bob@example.com")
    assert add_control(client, alice).status_code == 200
    mine = client.get("/register", headers=alice).json()
    assert mine["using"] == "own" and [c["name"] for c in mine["controls"]] == ["My control"] and mine["policies"] == []
    assert [c["name"] for c in client.get("/controls", headers=alice).json()] == ["My control"]
    theirs = client.get("/register", headers=bob).json()
    assert theirs["using"] == "sample" and {c["name"] for c in theirs["controls"]} == {"Sample MFA", "Sample escalation"}


def test_copy_sample_clones_and_relinks_policies(env):
    client, token, Session = env
    alice, bob = token("alice@example.com"), token("bob@example.com")
    r = client.post("/register/copy-sample", headers=alice)
    assert r.status_code == 200 and r.json() == {"policies": 2, "controls": 2}
    mine = client.get("/register", headers=alice).json()
    assert mine["using"] == "own"
    own_policy_ids = {p["id"] for p in mine["policies"]}
    with Session() as s:
        shared_ids = {p.id for p in s.scalars(select(Policy).where(Policy.owner_id.is_(None)))}
    assert own_policy_ids.isdisjoint(shared_ids)
    assert all(c["policy_id"] in own_policy_ids for c in mine["controls"])  # links point at her copies, not the sample
    assert client.post("/register/copy-sample", headers=alice).status_code == 409
    assert client.get("/register", headers=bob).json()["using"] == "sample"


def test_only_the_officer_can_change_the_register(env):
    client, token, _ = env
    head = token("head@example.com")
    assert add_control(client, head).status_code == 403
    assert client.post("/register/copy-sample", headers=head).status_code == 403
    assert client.post("/register/import", data={"kind": "controls"}, files=csv_file("name\n"), headers=head).status_code == 403
    assert client.get("/register", headers=head).status_code == 200  # reading is open to every role


def test_nobody_can_touch_another_users_or_the_shared_rows(env):
    client, token, Session = env
    alice, bob = token("alice@example.com"), token("bob@example.com")
    cid = add_control(client, alice).json()["id"]
    add_control(client, bob, name="Bob control")
    assert client.patch(f"/register/controls/{cid}", json={"name": "Hacked"}, headers=bob).status_code == 404
    assert client.delete(f"/register/controls/{cid}", headers=bob).status_code == 404
    with Session() as s:
        shared = s.scalars(select(Control).where(Control.owner_id.is_(None))).first().id
        shared_policy = s.scalars(select(Policy).where(Policy.owner_id.is_(None))).first().id
    assert client.patch(f"/register/controls/{shared}", json={"name": "Hacked"}, headers=alice).status_code == 404
    assert client.delete(f"/register/policies/{shared_policy}", headers=alice).status_code == 404


# ---------------------------------------------------------------- rules

def test_duplicates_and_cross_register_links_are_refused(env):
    client, token, _ = env
    alice, bob = token("alice@example.com"), token("bob@example.com")
    pid = client.post("/register/policies", json={"title": "T", "section": "S-1", "text": "x"}, headers=alice).json()["id"]
    assert client.post("/register/policies", json={"title": "t", "section": "s-1", "text": "y"}, headers=alice).status_code == 409
    assert add_control(client, alice, name="A", policy_id=pid).status_code == 200
    assert add_control(client, alice, name="a").status_code == 409
    bob_policy = client.post("/register/policies", json={"title": "B", "section": "B-1", "text": "z"}, headers=bob).json()["id"]
    assert add_control(client, alice, name="C", policy_id=bob_policy).status_code == 404  # another register's policy


def test_policy_in_use_cannot_be_deleted_until_unlinked(env):
    client, token, _ = env
    alice = token("alice@example.com")
    pid = client.post("/register/policies", json={"title": "T", "section": "S-1", "text": "x"}, headers=alice).json()["id"]
    cid = add_control(client, alice, policy_id=pid).json()["id"]
    assert client.delete(f"/register/policies/{pid}", headers=alice).status_code == 409
    assert client.patch(f"/register/controls/{cid}", json={"policy_id": None}, headers=alice).status_code == 200
    assert client.delete(f"/register/policies/{pid}", headers=alice).status_code == 200


def test_control_matched_by_a_finding_cannot_be_deleted(env):
    client, token, Session = env
    alice = token("alice@example.com")
    cid = add_control(client, alice).json()["id"]
    with Session() as s:
        c = Circular(title="C", file_path="x.pdf", page_count=1)
        s.add(c)
        s.flush()
        o = Obligation(circular_id=c.id, summary="s", source_quote="q", page=1)
        s.add(o)
        s.flush()
        s.add(Mapping(obligation_id=o.id, control_id=cid, coverage="covered", severity="low"))
        s.commit()
    r = client.delete(f"/register/controls/{cid}", headers=alice)
    assert r.status_code == 409 and "1 finding" in r.json()["detail"]


def test_edit_that_changes_nothing_is_rejected(env):
    client, token, _ = env
    alice = token("alice@example.com")
    cid = add_control(client, alice).json()["id"]
    assert client.patch(f"/register/controls/{cid}", json={"name": "My control"}, headers=alice).status_code == 400
    assert client.patch(f"/register/controls/{cid}", json={"owner": "Legal"}, headers=alice).json()["owner"] == "Legal"


# ---------------------------------------------------------------- import

def test_import_controls_csv_links_policies_skips_duplicates_and_warns(env):
    client, token, _ = env
    alice = token("alice@example.com")
    client.post("/register/policies", json={"title": "T", "section": "S-1 Access", "text": "x"}, headers=alice)
    add_control(client, alice, name="Existing")
    text = ("Name,Description,Owner,System,Policy Section\n"
            "New one,Does X,IT,SIEM,S-1 access\n"
            "Existing,dup,IT,,\n"
            "Orphan,Does Y,Ops,,Not a section\n"
            ",missing name,Ops,,\n")
    r = client.post("/register/import", data={"kind": "controls"}, files=csv_file(text), headers=alice)
    assert r.status_code == 200
    body = r.json()
    assert body["added"] == 2 and body["skipped"] == 2
    assert any("Row 5" in w for w in body["warnings"]) and any("no policy link" in w for w in body["warnings"])
    by = {c["name"]: c for c in client.get("/register", headers=alice).json()["controls"]}
    assert by["New one"]["policy_id"] is not None and by["Orphan"]["policy_id"] is None and by["New one"]["system"] == "SIEM"


def test_import_controls_xlsx(env):
    client, token, _ = env
    alice = token("alice@example.com")
    buf = io.BytesIO()
    pd.DataFrame([{"name": "Sheet control", "description": "d", "owner": "IT"}]).to_excel(buf, index=False)
    r = client.post("/register/import", data={"kind": "controls"},
                    files={"file": ("c.xlsx", buf.getvalue(), "application/vnd.ms-excel")}, headers=alice)
    assert r.status_code == 200 and r.json()["added"] == 1


def test_import_rejects_bad_files(env):
    client, token, _ = env
    alice = token("alice@example.com")

    def post(kind, files):
        return client.post("/register/import", data={"kind": kind}, files=files, headers=alice)

    assert post("controls", csv_file("name,owner\nx,y\n")).status_code == 422  # description column missing
    assert post("controls", {"file": ("c.pdf", b"%PDF", "application/pdf")}).status_code == 422
    assert post("policies", {"file": ("p.docx", b"x", "application/octet-stream")}).status_code == 422
    assert post("things", csv_file("a\n")).status_code == 400
    assert post("controls", csv_file("name,description,owner\n" + "x,y,z\n" * 500_000)).status_code == 413


def test_import_policy_markdown_uses_headings(env):
    client, token, _ = env
    alice = token("alice@example.com")
    md = ("# Information Security Policy\n\n## 1. Access\nUse MFA.\n\n## 2. Passwords\nRotate yearly.\n\n"
          "# KYC Manual\n## 1. Onboarding\nVerify ID.\n")
    r = client.post("/register/import", data={"kind": "policies"}, files=csv_file(md, "handbook.md"), headers=alice)
    assert r.json()["added"] == 3
    got = {(p["title"], p["section"]): p["text"] for p in client.get("/register", headers=alice).json()["policies"]}
    assert got[("Information Security Policy", "2. Passwords")] == "Rotate yearly."
    assert got[("KYC Manual", "1. Onboarding")] == "Verify ID."
    again = client.post("/register/import", data={"kind": "policies"}, files=csv_file(md, "handbook.md"), headers=alice).json()
    assert again["added"] == 0 and again["skipped"] == 3


def test_import_policy_text_without_headings_is_cut_into_parts():
    rows = registers.parse_policies("My_Policy.txt", ("Paragraph one. " * 60 + "\n\n" + "Paragraph two. " * 60).encode())
    assert len(rows) == 2 and rows[0]["title"] == "My Policy" and [r["section"] for r in rows] == ["Part 1", "Part 2"]


# ---------------------------------------------------------------- downstream use

def test_chatbot_answers_only_from_the_callers_register(env):
    client, token, _ = env
    alice, bob = token("alice@example.com"), token("bob@example.com")
    client.post("/register/policies", json={"title": "Alice Handbook", "section": "A-1", "text": "Badges expire yearly."}, headers=alice)
    assert client.get("/policy-chat/policies", headers=alice).json()["policies"] == ["Alice Handbook"]
    assert "Sample Security Policy" in client.get("/policy-chat/policies", headers=bob).json()["policies"]
    assert client.post("/policy-chat", json={"message": "hi", "history": [], "policy": "Sample Security Policy"},
                       headers=alice).status_code == 422  # not in her register


def test_analysis_uses_the_circular_owners_register(env):
    client, token, _ = env
    alice = token("alice@example.com")
    cid = client.post("/circulars", files={"file": ("c.pdf", pdf_bytes(), "application/pdf")}, headers=alice).json()["id"]
    client.post("/register/policies", json={"title": "T", "section": "S-1", "text": "x"}, headers=alice)  # policies, no controls
    r = client.post(f"/circulars/{cid}/analyze", headers=alice)
    assert r.status_code == 502 and "No controls loaded" in r.json()["detail"]  # the sample controls are not used


def test_circular_is_flagged_stale_after_a_register_change(env):
    client, token, Session = env
    alice = token("alice@example.com")
    cid = client.post("/circulars", files={"file": ("c.pdf", pdf_bytes(), "application/pdf")}, headers=alice).json()["id"]

    def flag():
        return client.get("/circulars", headers=alice).json()[0]["register_stale"]

    assert flag() is False  # never analysed
    with Session() as s:
        audit.write(s, "officer", "circular", cid, "analyze", None, {})
        s.commit()
    assert flag() is False
    add_control(client, alice)
    assert flag() is True
    with Session() as s:
        audit.write(s, "officer", "circular", cid, "reanalyze", None, {})
        s.commit()
    assert flag() is False


def test_reanalysis_clears_only_undecided_unmodified_work(env):
    _, _, Session = env
    with Session() as s:
        c = Circular(title="C", file_path="x.pdf", page_count=1)
        s.add(c)
        s.flush()

        def add(status, overridden=False, state="open"):
            o = Obligation(circular_id=c.id, summary=status, source_quote="q", page=1, status=status)
            s.add(o)
            s.flush()
            s.add(Mapping(obligation_id=o.id, coverage="gap", severity="low", overridden=overridden))
            s.add(Action(obligation_id=o.id, owner="IT", title="t", state=state))
            return o.id

        plain, kept_override, decided = add("pending"), add("pending", overridden=True), add("approved", state="in_progress")
        s.commit()
        result = registers.clear_pending_analysis(s, c.id)
        s.commit()
        assert result == {"mappings_cleared": 1, "actions_cleared": 2}
        left = {m.obligation_id for m in s.scalars(select(Mapping))}
        assert plain not in left and {kept_override, decided} <= left
        assert s.scalars(select(Action).where(Action.obligation_id == decided)).first().state == "in_progress"


def test_register_changes_are_audited_and_visible_only_to_their_owner(env):
    client, token, _ = env
    alice, bob = token("alice@example.com"), token("bob@example.com")
    add_control(client, alice)
    rows = client.get("/audit", params={"entity": "register"}, headers=alice).json()
    assert [r["action"] for r in rows] == ["add_control"] and json.loads(rows[0]["after"])["name"] == "My control"
    assert client.get("/audit", params={"entity": "register"}, headers=bob).json() == []
    assert client.get("/audit/verify", headers=alice).json()["ok"] is True
