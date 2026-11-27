"""Hallucination tripwire (S1): the fake is caught by the real verifier and never leaks into real outputs."""
import csv
import io
import json

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import config
import llm
import main
import mapping
import tripwire
from models import Base, Circular, Control, Mapping, Obligation, Page

REAL_QUOTE = "report cyber incidents to CERT-In within six hours of detection"


@pytest.fixture()
def env(tmp_path, monkeypatch):
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    Session = sessionmaker(bind=engine, expire_on_commit=False)
    with Session() as s:
        c = Circular(title="Test circular", regulator="RBI", file_path="x.pdf", page_count=2)
        c.pages = [Page(page_no=1, text=f"4.2 Entities shall {REAL_QUOTE}."), Page(page_no=2, text="Other text.")]
        s.add(c)
        s.flush()
        s.add(Obligation(circular_id=c.id, summary="Report incidents", action="Report", responsible_function="CISO",
                         clause_id="4.2", page=1, source_quote=REAL_QUOTE, llm_confidence=0.9, quote_match=1.0,
                         confidence=0.76, status="approved"))
        s.add(Control(name="Incident logging", description="Incidents are logged.", owner="IT Security"))
        s.commit()

    def override():
        db = Session()
        try:
            yield db
            db.commit()
        finally:
            db.close()

    main.app.dependency_overrides[main.get_db] = override
    monkeypatch.setattr(config, "DEMO_TOOLS", True)
    monkeypatch.setattr(config, "CACHE_DIR", tmp_path)
    monkeypatch.setattr(config, "LLM_PRIMARY", "gemini")
    monkeypatch.setattr(config, "LLM_FALLBACK", "none")
    monkeypatch.setattr(config, "EMBED_BACKEND", "tfidf")
    yield TestClient(main.app), Session
    main.app.dependency_overrides.clear()


def test_fabricated_clause_is_caught_by_the_real_verifier(env):
    client, _ = env
    r = client.post("/debug/tripwire").json()
    assert r["llm_confidence"] == 0.95  # the model "sounded sure"
    assert r["quote_match"] == 0.0 and r["confidence"] < 0.6 and r["caught"] is True
    ob = client.get(f"/obligations/{r['id']}").json()
    assert ob["is_synthetic"] and ob["status"] == "pending" and ob["needs_careful_review"]


def test_the_catch_is_real_not_hard_coded(env):
    """Put the fake's text into the document and it is no longer caught: the check is genuine."""
    client, Session = env
    quote = tripwire.FAKES[0][1]
    with Session() as s:
        s.add(Page(circular_id=1, page_no=3, text=f"31(g) {quote}"))
        s.commit()
    r = client.post("/debug/tripwire").json()
    assert r["quote_match"] == 1.0 and r["caught"] is False


def test_fake_sorts_first_in_the_review_queue_and_cycles_through_fakes(env):
    client, _ = env
    a, b = client.post("/debug/tripwire").json(), client.post("/debug/tripwire").json()
    assert a["source_quote"] != b["source_quote"]
    queue = client.get("/obligations").json()  # no status filter = all; lowest confidence first
    assert {queue[0]["id"], queue[1]["id"]} == {a["id"], b["id"]}


def test_injection_and_removal_are_audited_and_the_chain_stays_valid(env):
    client, _ = env
    fake = client.post("/debug/tripwire").json()
    assert client.delete("/debug/tripwire").json() == {"removed": 1}
    actions = [r["action"] for r in client.get("/audit", params={"entity_id": fake["id"]}).json()]
    assert set(actions) == {"tripwire_inject", "tripwire_remove"}
    assert client.get("/audit/verify").json()["ok"] is True


def test_removal_leaves_real_findings_untouched(env):
    client, _ = env
    client.post("/debug/tripwire")
    client.post("/debug/tripwire")
    assert client.delete("/debug/tripwire").json() == {"removed": 2}
    rows = client.get("/obligations").json()
    assert [r["clause_id"] for r in rows] == ["4.2"] and not rows[0]["is_synthetic"]
    assert client.delete("/debug/tripwire").json() == {"removed": 0}


def test_synthetic_findings_never_reach_the_export(env):
    client, _ = env
    fake = client.post("/debug/tripwire").json()
    assert client.patch(f"/obligations/{fake['id']}", json={"decision": "approve"}).status_code == 200  # officer approves it
    rows = list(csv.DictReader(io.StringIO(client.get("/export").text)))
    assert [r["clause_id"] for r in rows] == ["4.2"]


def test_synthetic_clauses_cannot_be_cited_in_a_summary(env, monkeypatch):
    client, _ = env
    fake = client.post("/debug/tripwire").json()
    monkeypatch.setitem(llm.PROVIDERS, "gemini", lambda s, p: json.dumps({"points": [
        {"text": "Real duty.", "clauses": ["4.2"]}, {"text": "Fake duty.", "clauses": [fake["clause_id"]]}]}))
    assert client.post("/circulars/1/summary").json()["summary"] == [{"text": "Real duty.", "clauses": ["4.2"]}]


def test_synthetic_findings_are_never_sent_to_mapping(env, monkeypatch):
    client, Session = env
    fake = client.post("/debug/tripwire").json()
    seen = []
    monkeypatch.setitem(llm.PROVIDERS, "gemini", lambda s, p: seen.append(p) or json.dumps({"results": [], "ratings": []}))
    with Session() as s:
        stats = mapping.map_and_gap(s, 1)
        s.commit()
        assert stats["analysed"] == 1  # only the one real, unmapped obligation
        assert s.query(Mapping).filter(Mapping.obligation_id == fake["id"]).count() == 0
    assert seen and all(f'"obligation_id": {fake["id"]}' not in p for p in seen)


def test_only_the_officer_can_run_it_and_it_can_be_switched_off(env, monkeypatch):
    client, _ = env
    assert client.post("/debug/tripwire", headers={"X-Role": "control_owner"}).status_code == 403
    assert client.delete("/debug/tripwire", headers={"X-Role": "head_of_compliance"}).status_code == 403
    monkeypatch.setattr(config, "DEMO_TOOLS", False)
    assert client.post("/debug/tripwire").status_code == 404


def test_tripwire_needs_a_loaded_circular(env):
    client, _ = env
    assert client.post("/debug/tripwire", params={"circular_id": 999}).status_code == 404
