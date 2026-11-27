"""Dashboard aggregates (FR9), CSV export (FR11) and circular summary (FR10)."""
import csv
import io
import json
from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import config
import llm
import main
from models import Action, Base, Circular, Mapping, Obligation


@pytest.fixture()
def env(tmp_path, monkeypatch):
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    Session = sessionmaker(bind=engine, expire_on_commit=False)
    soon = (date.today() + timedelta(days=10)).isoformat()

    with Session() as s:
        c = Circular(title="Test circular", regulator="RBI", file_path="x.pdf", page_count=1)
        s.add(c)
        s.flush()

        def ob(clause, status, conf, deadline=None, kind="none"):
            o = Obligation(circular_id=c.id, summary=f"Obligation {clause}", action="Do it", responsible_function="CISO",
                           deadline=deadline, deadline_kind=kind, clause_id=clause, page=1,
                           source_quote=f"quote {clause}", llm_confidence=0.9, quote_match=1.0, confidence=conf,
                           status=status)
            s.add(o)
            s.flush()
            return o

        o1 = ob("C1", "pending", 0.5, soon, "absolute")
        o2 = ob("C2", "edited", 0.9, "within 6 hours", "relative")
        o3 = ob("C3", "approved", 0.9)
        o4 = ob("C4", "rejected", 0.9)
        for o, cov, sev in ((o1, "gap", "high"), (o2, "partial", "medium"), (o3, "covered", "low"), (o4, "gap", "high")):
            s.add(Mapping(obligation_id=o.id, coverage=cov, severity=sev, reason="r"))
        s.add(Action(obligation_id=o1.id, owner="IT Security", title="Fix it", draft_update="ADD x"))
        s.add(Action(obligation_id=o2.id, owner="Legal", title='=HYPERLINK("http://evil","x")', draft_update="+cmd"))
        s.commit()

    def override():
        db = Session()
        try:
            yield db
            db.commit()
        finally:
            db.close()

    main.app.dependency_overrides[main.get_db] = override
    monkeypatch.setattr(config, "CACHE_DIR", tmp_path)
    monkeypatch.setattr(config, "LLM_PRIMARY", "gemini")
    monkeypatch.setattr(config, "LLM_FALLBACK", "none")
    yield TestClient(main.app), soon
    main.app.dependency_overrides.clear()


def test_dashboard_counts_match_the_data(env):
    client, soon = env
    d = client.get("/dashboard").json()
    assert d["totals"] == {"obligations": 4, "open": 3, "pending_review": 1, "low_confidence_pending": 1,
                           "open_actions": 2, "unmapped": 0, "actions_needing_rereview": 0}
    assert d["by_status"] == {"pending": 1, "approved": 1, "edited": 1, "rejected": 1}
    assert d["by_severity"] == {"high": 1, "medium": 1, "low": 1}  # the rejected high is not open
    assert d["by_coverage"] == {"gap": 1, "partial": 1, "covered": 1}
    assert sum(d["by_status"].values()) == d["totals"]["obligations"]
    assert sum(d["by_severity"].values()) == d["totals"]["open"] == sum(d["priority_bands"].values())


def test_dashboard_deadlines_and_top_priority(env):
    client, soon = env
    d = client.get("/dashboard").json()
    assert [x["deadline"] for x in d["deadlines"]] == [soon] and d["deadlines"][0]["days"] == 10
    assert d["relative_deadline_count"] == 1
    assert d["priority_bands"]["critical"] == 1  # high gap due in 10 days
    assert [t["clause_id"] for t in d["top_priority"]] == ["C1"]  # pending findings only
    assert d["by_circular"][0]["gaps"] == 1 and d["by_circular"][0]["pending"] == 1


def test_dashboard_can_filter_by_circular(env):
    client, _ = env
    assert client.get("/dashboard", params={"circular_id": 999}).json()["totals"]["obligations"] == 0


def test_export_contains_only_approved_or_edited_and_neutralises_formulas(env):
    client, _ = env
    r = client.get("/export")
    assert r.headers["content-type"].startswith("text/csv") and "attachment" in r.headers["content-disposition"]
    rows = list(csv.DictReader(io.StringIO(r.text)))
    assert sorted(x["clause_id"] for x in rows) == ["C2", "C3"]  # not pending C1, not rejected C4
    by = {x["clause_id"]: x for x in rows}
    assert by["C2"]["task_title"].startswith("'=")  # formula neutralised
    assert by["C2"]["draft_update"].startswith("'+")
    assert by["C2"]["task_owner"] == "Legal" and by["C3"]["task_title"] == ""


def test_circulars_list_reports_progress_fields(env):
    client, _ = env
    c = client.get("/circulars").json()[0]
    assert (c["obligation_count"], c["analysed_count"], c["pending_count"], c["summary"]) == (4, 4, 1, None)


def _fake_summary(monkeypatch, points):
    monkeypatch.setitem(llm.PROVIDERS, "gemini", lambda s, p: json.dumps({"points": points}))


def test_summary_keeps_only_points_citing_real_clauses(env, monkeypatch):
    client, _ = env
    _fake_summary(monkeypatch, [
        {"text": "Report incidents fast.", "clauses": ["C1", "C99"]},   # C99 does not exist: dropped, point kept
        {"text": "Invented duty.", "clauses": ["C99"]},                  # no valid citation: whole point dropped
        {"text": "Cites a rejected finding.", "clauses": ["C4"]},        # rejected clause is not valid
        {"text": "Board duty.", "clauses": ["C2", "C3"]}])
    body = client.post("/circulars/1/summary").json()
    assert body["summary"] == [{"text": "Report incidents fast.", "clauses": ["C1"]},
                               {"text": "Board duty.", "clauses": ["C2", "C3"]}]
    stored = client.get("/circulars").json()[0]["summary"]
    assert stored == body["summary"]
    assert any(a["action"] == "summarise" for a in client.get("/audit").json())


def test_summary_offline_without_cache_is_503_and_unknown_circular_404(env, monkeypatch):
    client, _ = env
    monkeypatch.setattr(config, "LLM_PRIMARY", "cache_only")
    assert client.post("/circulars/1/summary").status_code == 503
    assert client.post("/circulars/999/summary").status_code == 404
