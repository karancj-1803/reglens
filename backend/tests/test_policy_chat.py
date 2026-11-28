"""Policy chatbot (FR12): grounded answers with citations, refusal when no approved policy supports the question."""
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import config
import main
import policy_chat as pc
from models import Base, Policy
from schemas import ChatTurn, PolicyAnswer

POLICIES = [
    ("Information Security Policy", "IS-2 Access Control",
     "Access is granted on least privilege, reviewed quarterly, and revoked within 24 hours of exit."),
    ("Information Security Policy", "IS-3 Passwords",
     "Passwords must be at least 12 characters and changed every 90 days. Multi-factor authentication is mandatory for remote access."),
    ("Incident Response Policy", "IR-1 Reporting",
     "Security incidents are reported to the CISO within one hour and triaged by severity."),
    ("Business Continuity Policy", "BC-1 Backups",
     "Critical systems are backed up daily and restore tests run every quarter."),
]


@pytest.fixture(autouse=True)
def offline(tmp_path, monkeypatch):
    """Local TF-IDF retrieval and no LLM: deterministic, no network."""
    monkeypatch.setattr(config, "EMBED_BACKEND", "tfidf")
    monkeypatch.setattr(config, "LLM_PRIMARY", "cache_only")
    monkeypatch.setattr(config, "CACHE_DIR", tmp_path)


@pytest.fixture()
def seeded(db):
    for t, s, x in POLICIES:
        db.add(Policy(title=t, section=s, text=x))
    db.commit()
    return db


def test_grounded_answer_cites_the_supporting_policy(seeded):
    r = pc.answer(seeded, "How quickly is access revoked when someone leaves?", [])
    assert r["refused"] is False
    assert r["citations"][0]["section"] == "IS-2 Access Control"
    assert r["citations"][0]["title"] == "Information Security Policy"
    assert "24 hours" in r["reply"] and "24 hours" in r["citations"][0]["snippet"]
    assert set(r["citations"][0]) == {"policy_id", "title", "section", "snippet", "score"}


@pytest.mark.parametrize("question", [
    "What is the capital of France?",
    "What is the policy on pets in the office?",
    "How many vacation days do I get?",
])
def test_unsupported_questions_are_refused(seeded, question):
    r = pc.answer(seeded, question, [])
    assert r["refused"] is True
    assert r["citations"] == []
    assert r["reply"] == pc.REFUSAL


def test_follow_up_uses_the_previous_question(seeded):
    history = [ChatTurn(role="user", content="How often are passwords changed?"),
               ChatTurn(role="assistant", content="Every 90 days.")]
    r = pc.answer(seeded, "and for remote access?", history)
    assert r["refused"] is False
    assert r["citations"][0]["section"] == "IS-3 Passwords"
    # The same short message with no history has nothing to anchor to.
    assert pc.answer(seeded, "and what about that?", [])["refused"] is True


def test_standalone_question_is_not_glued_to_the_previous_turn(seeded):
    history = [ChatTurn(role="user", content="How quickly is access revoked when someone leaves?"),
               ChatTurn(role="assistant", content="Within 24 hours.")]
    assert pc.answer(seeded, "What is the policy on pets in the office?", history)["refused"] is True


def test_empty_handbook_says_so_instead_of_a_generic_refusal(db):
    r = pc.answer(db, "How quickly is access revoked?", [])
    assert r["refused"] is True and r["reply"] == pc.NO_POLICIES and r["citations"] == []


def test_policy_filter_limits_what_can_be_cited(seeded):
    ask = "How quickly is access revoked when someone leaves?"
    assert pc.answer(seeded, ask, [], "Information Security Policy")["refused"] is False
    assert pc.answer(seeded, ask, [], "Business Continuity Policy")["refused"] is True


def test_llm_answer_is_used_when_its_citations_are_real(seeded, monkeypatch):
    target = next(p for p in seeded.query(Policy) if p.section == "IS-2 Access Control")
    monkeypatch.setattr(pc, "complete_json", lambda *a, **k: PolicyAnswer(
        supported=True, answer="Access is revoked within 24 hours.", cited_ids=[target.id]))
    r = pc.answer(seeded, "How quickly is access revoked when someone leaves?", [])
    assert (r["mode"], r["refused"], r["reply"]) == ("llm", False, "Access is revoked within 24 hours.")
    assert [c["policy_id"] for c in r["citations"]] == [target.id]


@pytest.mark.parametrize("llm_reply", [
    PolicyAnswer(supported=False),
    PolicyAnswer(supported=True, answer="Made up.", cited_ids=[9999]),  # cites a policy we never retrieved
    PolicyAnswer(supported=True, answer="No citation.", cited_ids=[]),
])
def test_llm_reply_without_valid_support_is_refused(seeded, monkeypatch, llm_reply):
    monkeypatch.setattr(pc, "complete_json", lambda *a, **k: llm_reply)
    r = pc.answer(seeded, "How quickly is access revoked when someone leaves?", [])
    assert r["refused"] is True and r["citations"] == []


def test_llm_is_not_called_when_retrieval_finds_nothing(seeded, monkeypatch):
    def boom(*a, **k):
        raise AssertionError("LLM must not be asked about an uncovered question")
    monkeypatch.setattr(pc, "complete_json", boom)
    assert pc.answer(seeded, "What is the capital of France?", [])["refused"] is True


@pytest.fixture()
def client():
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    Session = sessionmaker(bind=engine, expire_on_commit=False)
    with Session() as s:
        for t, sec, x in POLICIES:
            s.add(Policy(title=t, section=sec, text=x))
        s.commit()

    def override():
        db = Session()
        try:
            yield db
            db.commit()
        finally:
            db.close()

    main.app.dependency_overrides[main.get_db] = override
    yield TestClient(main.app)
    main.app.dependency_overrides.clear()


def test_endpoint_returns_the_structured_response(client):
    r = client.post("/policy-chat", json={"message": "How often are passwords changed?", "history": []})
    assert r.status_code == 200
    body = r.json()
    assert body["refused"] is False and body["citations"][0]["section"] == "IS-3 Passwords"
    assert {"reply", "refused", "citations"} <= set(body)


def test_endpoint_refuses_and_validates(client):
    r = client.post("/policy-chat", json={"message": "Who won the cricket world cup?"})
    assert r.status_code == 200 and r.json()["refused"] is True
    assert client.post("/policy-chat", json={"message": ""}).status_code == 422
    assert client.post("/policy-chat", json={"message": "hi", "history": [{"role": "system", "content": "x"}]}).status_code == 422
    assert client.post("/policy-chat", json={"message": "hi", "policy": "Nope"}).status_code == 422
    assert "Incident Response Policy" in client.get("/policy-chat/policies").json()["policies"]
