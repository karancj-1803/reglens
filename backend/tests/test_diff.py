"""Amendment diff (S2): classification, exact word diff, and the audited impact on approved work."""
import json

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import config
import diff
import llm
import main
from models import Action, AuditLog, Base, Circular, Obligation

A1 = "REs shall conduct vulnerability assessment at least once every six months for all critical systems."
A2 = "The Board shall approve the information security policy annually."
A3 = "REs shall maintain a register of all vendors that have access to customer data."
A4 = "REs shall keep backup tapes in a fireproof off-site vault with dual-key access."
A5 = "REs shall appoint a nodal officer for grievance redressal within seven days of onboarding."
A6 = "REs shall review firewall rules every quarter and record the outcome."
A7 = "REs shall encrypt customer data at rest using approved algorithms and key management."
B1 = A1.replace("six months", "three months")
B2 = "The Board shall approve the information security policy every year."
B8 = "REs shall report every cyber incident to CERT-In within six hours of detection."


@pytest.fixture()
def env(tmp_path, monkeypatch):
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    Session = sessionmaker(bind=engine, expire_on_commit=False)
    monkeypatch.setattr(config, "CACHE_DIR", tmp_path)
    monkeypatch.setattr(config, "EMBED_BACKEND", "tfidf")
    monkeypatch.setattr(config, "LLM_PRIMARY", "gemini")
    monkeypatch.setattr(config, "LLM_FALLBACK", "none")

    ids = {}
    with Session() as s:
        old = Circular(title="Directions 2023", regulator="RBI", file_path="a.pdf", page_count=1)
        new = Circular(title="Directions 2024 (amended)", regulator="RBI", file_path="b.pdf", page_count=1)
        s.add_all([old, new])
        s.flush()
        ids["old"], ids["new"] = old.id, new.id

        def ob(circ, tag, clause, quote, status="pending", **kw):
            o = Obligation(circular_id=circ.id, summary=f"Summary {tag}", action="Do it", responsible_function="CISO",
                           clause_id=clause, page=1, source_quote=quote, llm_confidence=0.9, quote_match=1.0,
                           confidence=0.8, status=status, **kw)
            s.add(o)
            s.flush()
            ids[tag] = o.id
            return o

        for tag, clause, q, st in (("a1", "Para 1", A1, "approved"), ("a2", "Para 2", A2, "approved"),
                                   ("a3", "Para 3", A3, "approved"), ("a4", "Para 4", A4, "edited"),
                                   ("a5", "Para 5", A5, "rejected"), ("a6", "Para 6", A6, "pending")):
            ob(old, tag, clause, q, st)
        a7 = ob(old, "a7", "Para 7", A7, "edited")
        a7.summary = "Officer-edited summary of encryption duty"
        for tag in ("a1", "a2", "a3", "a4"):
            s.add(Action(obligation_id=ids[tag], owner="IT Security", title=f"Task {tag}", draft_update="x", state="open"))
        for tag, clause, q in (("b1", "Para 1", B1), ("b2", "Para 2", B2), ("b3", "Para 3", A3), ("b5", "Para 5", A5),
                               ("b6", "Para 6", A6), ("b7", "Para 7", A7), ("b8", "Para 8", B8)):
            ob(new, tag, clause, q)
        s.commit()

    def override():
        db = Session()
        try:
            yield db
            db.commit()
        finally:
            db.close()

    main.app.dependency_overrides[main.get_db] = override
    yield TestClient(main.app), Session, ids
    main.app.dependency_overrides.clear()


def fake_notes(monkeypatch):
    def fake(system, prompt):
        payload = json.loads(prompt.split("\n", 1)[1])
        return json.dumps({"notes": [{"obligation_id": p["obligation_id"], "impact": "stricter",
                                      "description": f"Changed wording in {p['clause']}."} for p in payload]})
    monkeypatch.setitem(llm.PROVIDERS, "gemini", fake)


def test_word_diff_is_exact_and_reconstructs_both_versions():
    old_t, new_t = "tests every six months for critical systems", "tests every three months for critical systems"
    segs = diff.word_diff(old_t, new_t)
    assert {"op": "delete", "text": "six"} in segs and {"op": "insert", "text": "three"} in segs
    assert " ".join(s["text"] for s in segs if s["op"] in ("equal", "delete")) == old_t
    assert " ".join(s["text"] for s in segs if s["op"] in ("equal", "insert")) == new_t


def test_classification_counts(env, monkeypatch):
    client, _, ids = env
    fake_notes(monkeypatch)
    d = client.get("/diff", params={"old_id": ids["old"], "new_id": ids["new"]}).json()
    assert d["counts"] == {"unchanged": 4, "changed": 2, "new": 1, "withdrawn": 1}
    assert [n["id"] for n in d["new_clauses"]] == [ids["b8"]]
    assert [w["id"] for w in d["withdrawn"]] == [ids["a4"]] and d["withdrawn"][0]["has_action"] is True


def test_changed_clauses_pair_with_their_own_old_version(env, monkeypatch):
    client, _, ids = env
    fake_notes(monkeypatch)
    d = client.get("/diff", params={"old_id": ids["old"], "new_id": ids["new"]}).json()
    pairs = {(c["old_id"], c["new_id"]) for c in d["changed"]}
    assert pairs == {(ids["a1"], ids["b1"]), (ids["a2"], ids["b2"])}
    c1 = next(c for c in d["changed"] if c["new_id"] == ids["b1"])
    assert {"op": "insert", "text": "three"} in c1["diff"] and c1["note"]["impact"] == "stricter"


def test_impact_is_computed_before_anything_is_written(env, monkeypatch):
    client, Session, ids = env
    fake_notes(monkeypatch)
    d = client.get("/diff", params={"old_id": ids["old"], "new_id": ids["new"]}).json()
    # a1, a2 approved + a4 edited are changed or withdrawn; a3, a5, a7 are unchanged decisions to carry.
    assert d["impact"] == {"decisions_affected": 3, "actions_to_rereview": 3, "decisions_to_carry_forward": 3}
    with Session() as s:
        assert s.query(AuditLog).count() == 0 and s.query(Action).filter_by(state="needs_rereview").count() == 0


def test_apply_flags_only_invalidated_actions_and_audits_each(env):
    client, Session, ids = env
    r = client.post("/diff/apply", json={"old_id": ids["old"], "new_id": ids["new"]})
    assert r.status_code == 200 and r.json() == {"decisions_affected": 3, "actions_flagged": 3, "carried_forward": 3}
    with Session() as s:
        states = {a.obligation_id: a.state for a in s.query(Action)}
        assert states[ids["a1"]] == states[ids["a2"]] == states[ids["a4"]] == "needs_rereview"
        assert states[ids["a3"]] == "open"  # the unchanged clause's task is untouched
        acts = [a.action for a in s.query(AuditLog)]
        assert acts.count("needs_rereview") == 3 and acts.count("carry_forward") == 3
        assert s.get(Circular, ids["new"]).supersedes_id == ids["old"]
    assert client.get("/audit/verify").json()["ok"] is True


def test_carry_forward_reaches_only_unchanged_clauses(env):
    client, Session, ids = env
    client.post("/diff/apply", json={"old_id": ids["old"], "new_id": ids["new"]})
    with Session() as s:
        get = lambda t: s.get(Obligation, ids[t])
        assert get("b3").status == "approved" and get("b5").status == "rejected" and get("b7").status == "edited"
        assert get("b7").summary == "Officer-edited summary of encryption duty"  # the officer's wording is kept
        assert get("b1").status == "pending" and get("b2").status == "pending"  # changed: needs a fresh decision
        assert get("b8").status == "pending" and get("b6").status == "pending"  # new and never-decided stay pending


def test_apply_is_idempotent(env):
    client, Session, ids = env
    body = {"old_id": ids["old"], "new_id": ids["new"]}
    client.post("/diff/apply", json=body)
    with Session() as s:
        rows_before = s.query(AuditLog).count()
    again = client.post("/diff/apply", json=body).json()
    assert again["actions_flagged"] == 0 and again["carried_forward"] == 0
    with Session() as s:  # only the apply summary row is added; no repeated flags or carries
        assert s.query(AuditLog).count() == rows_before + 1


def test_carry_forward_can_be_switched_off(env):
    client, Session, ids = env
    r = client.post("/diff/apply", json={"old_id": ids["old"], "new_id": ids["new"], "carry_forward": False}).json()
    assert r["carried_forward"] == 0 and r["actions_flagged"] == 3
    with Session() as s:
        assert s.get(Obligation, ids["b3"]).status == "pending"


def test_the_diff_survives_an_llm_failure(env, monkeypatch):
    client, _, ids = env
    monkeypatch.setattr(config, "LLM_PRIMARY", "cache_only")  # offline and nothing cached
    d = client.get("/diff", params={"old_id": ids["old"], "new_id": ids["new"]}).json()
    assert d["counts"]["changed"] == 2 and d["notes_error"] and d["changed"][0]["note"] is None
    assert d["changed"][0]["diff"]  # the exact word diff needs no LLM


def test_dashboard_counts_actions_needing_rereview(env):
    client, _, ids = env
    assert client.get("/dashboard").json()["totals"]["actions_needing_rereview"] == 0
    client.post("/diff/apply", json={"old_id": ids["old"], "new_id": ids["new"]})
    assert client.get("/dashboard").json()["totals"]["actions_needing_rereview"] == 3


def test_only_the_officer_can_apply_and_bad_input_is_rejected(env):
    client, _, ids = env
    body = {"old_id": ids["old"], "new_id": ids["new"]}
    assert client.post("/diff/apply", json=body, headers={"X-Role": "head_of_compliance"}).status_code == 403
    assert client.get("/diff", params={"old_id": 1, "new_id": 1}).status_code == 400
    assert client.get("/diff", params={"old_id": 1, "new_id": 999}).status_code == 404


def test_identical_duplicate_clauses_pair_one_to_one(env):
    _, Session, ids = env
    with Session() as s:
        for circ in (ids["old"], ids["new"]):
            for clause in ("Dup A", "Dup B"):
                s.add(Obligation(circular_id=circ, summary="Dup", action="x", responsible_function="x", clause_id=clause,
                                 page=1, source_quote="Compliance team shall tell the Board about new rules promptly.",
                                 llm_confidence=0.9, quote_match=1.0, confidence=0.8))
        s.commit()
        pairs = diff.match(diff._load(s, ids["old"]), diff._load(s, ids["new"]))
        dups = [(o.clause_id, n.clause_id) for o, n, _ in pairs if o.clause_id.startswith("Dup")]
        assert sorted(dups) == [("Dup A", "Dup A"), ("Dup B", "Dup B")]
