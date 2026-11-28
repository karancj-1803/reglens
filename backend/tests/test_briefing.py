"""Gap 4: executive briefing. Only officer-approved findings are presented; content from PDFs is escaped."""
import json
from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import main
from briefing import collect
from models import Action, Base, Circular, Control, Mapping, Obligation, Policy

PAST = (date.today() - timedelta(days=10)).isoformat()
SOON = (date.today() + timedelta(days=20)).isoformat()
LATER = (date.today() + timedelta(days=200)).isoformat()


def build(s):
    pol = Policy(title="Information Security Policy", section="IS-2 Access Control", text="t")
    pol2 = Policy(title="Incident Response Plan", section="IR-1 Escalation", text="t")
    s.add_all([pol, pol2])
    s.flush()
    ctl = Control(name="Privileged MFA", description="d", owner="IT Security", policy_id=pol.id)
    ctl2 = Control(name="Incident escalation", description="d", owner="IT Security", policy_id=pol2.id)
    s.add_all([ctl, ctl2])
    s.flush()
    pts = [{"text": "Report incidents <script>alert(1)</script> | fast", "clauses": ["4.2(b)"]}]
    c = Circular(title="IT Governance Direction", regulator="RBI", issue_date="2026-04-01", file_path="x.pdf",
                 page_count=40, file_sha256="a" * 64, summary=json.dumps(pts))
    s.add(c)
    s.flush()

    def add(clause, text, status="approved", cov="gap", sev="high", control=None, dl=None, kind="none",
            action=None, synthetic=False):
        o = Obligation(circular_id=c.id, summary=text, clause_id=clause, page=3, source_quote="q", status=status,
                       deadline=dl, deadline_kind=kind, responsible_function="CISO", is_synthetic=synthetic)
        s.add(o)
        s.flush()
        s.add(Mapping(obligation_id=o.id, coverage=cov, severity=sev, control_id=control.id if control else None,
                      policy_id=control.policy_id if control else None))
        if action:
            s.add(Action(obligation_id=o.id, owner="IT Security", title="t", state=action, due_date=dl))

    add("A1", "Enforce MFA for privileged users", control=ctl, dl=SOON, kind="absolute", action="in_progress")
    add("A2", "Escalate incidents within six hours", cov="partial", sev="medium", control=ctl2, dl="within 6 hours", kind="relative")
    add("A3", "Retain logs for 180 days", cov="gap", sev="low", dl=PAST, kind="absolute")
    add("A4", "Board reviews policy yearly", cov="covered", sev="low", control=ctl)
    add("A5", "Edited obligation", status="edited", cov="gap", sev="medium", dl=LATER, kind="absolute")
    add("P1", "SECRET PENDING FINDING", status="pending")
    add("R1", "SECRET REJECTED FINDING", status="rejected")
    add("D1", "SECRET DEMO FINDING", synthetic=True)
    return c.id


@pytest.fixture()
def env():
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    Session = sessionmaker(bind=engine, expire_on_commit=False)
    with Session() as s:
        cid = build(s)
        s.commit()

    def override():
        db = Session()
        try:
            yield db
            db.commit()
        finally:
            db.close()

    main.app.dependency_overrides[main.get_db] = override
    yield TestClient(main.app), cid, Session
    main.app.dependency_overrides.clear()


def test_html_briefing_states_scope_and_excludes_unreviewed_findings(env):
    client, cid, _ = env
    r = client.get(f"/circulars/{cid}/briefing")
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/html")
    html = r.text
    assert "Based on 5 of 7 extracted obligations" in html  # the demo finding is not counted at all
    assert "1 pending and 1 rejected findings are excluded" in html
    for secret in ("SECRET PENDING", "SECRET REJECTED", "SECRET DEMO"):
        assert secret not in html
    assert "Enforce MFA for privileged users" in html and "Edited obligation" in html


def test_pdf_derived_text_is_escaped_in_html_and_pipes_in_markdown(env):
    client, cid, _ = env
    html = client.get(f"/circulars/{cid}/briefing").text
    assert "<script>alert(1)" not in html and "&lt;script&gt;alert(1)&lt;/script&gt;" in html
    md = client.get(f"/circulars/{cid}/briefing", params={"format": "md"}).text
    assert "\\| fast" in md


def test_exposure_matrix_counts_only_reviewed_findings(env):
    _, cid, Session = env
    with Session() as s:
        d = collect(s, s.get(Circular, cid))
    assert d["matrix"]["gap"] == {"high": 1, "medium": 1, "low": 1}
    assert d["matrix"]["partial"] == {"high": 0, "medium": 1, "low": 0}
    assert d["matrix"]["covered"] == {"high": 0, "medium": 0, "low": 1}
    assert [w["clause"] for w in d["attention"]] == ["A1", "A5", "A2"]  # high gap, medium gap, medium partial


def test_affected_policies_group_gaps_and_count_unmapped_ones(env):
    _, cid, Session = env
    with Session() as s:
        d = collect(s, s.get(Circular, cid))
    groups = {(g["title"], g["section"]): g for g in d["policies"]}
    assert groups[("Information Security Policy", "IS-2 Access Control")]["high"] == 1
    assert groups[("Incident Response Plan", "IR-1 Escalation")]["findings"] == 1
    assert d["no_policy"] == 2  # A3 and A5 have no matched control, so no policy section


def test_schedule_is_dated_first_then_relative_and_flags_overdue(env):
    client, cid, _ = env
    sched = client.get(f"/circulars/{cid}/briefing").text.split("4. Implementation schedule")[1]
    assert sched.index(PAST) < sched.index(SOON) < sched.index(LATER) < sched.index("within 6 hours")
    assert "10 days overdue" in sched and "In progress" in sched and "No task drafted" in sched
    assert "Board reviews policy yearly" not in sched  # covered findings need no schedule entry


def test_attention_table_is_capped_and_says_so(env):
    client, cid, Session = env
    with Session() as s:
        for i in range(12):
            o = Obligation(circular_id=cid, summary=f"Extra {i}", clause_id=f"X{i}", page=1, source_quote="q", status="approved")
            s.add(o)
            s.flush()
            s.add(Mapping(obligation_id=o.id, coverage="gap", severity="high"))
        s.commit()
    html = client.get(f"/circulars/{cid}/briefing").text
    assert "further high and medium findings are in the CSV action plan" in html
    assert html.split("3. Affected policies")[0].count("Extra ") == 7  # 8 rows shown: A1 first, then 7 extras


def test_markdown_download_has_tables_and_filename(env):
    client, cid, _ = env
    r = client.get(f"/circulars/{cid}/briefing", params={"format": "md"})
    assert r.headers["content-disposition"] == f'attachment; filename="reglens_briefing_{cid}.md"'
    assert r.text.startswith("# Executive briefing: IT Governance Direction")
    assert "| Gap | 1 | 1 | 1 |" in r.text and "## 4. Implementation schedule" in r.text


def test_circular_with_nothing_approved_still_renders_honestly(env):
    client, _, Session = env
    with Session() as s:
        c = Circular(title="Empty", regulator="SEBI", file_path="y.pdf", page_count=1)
        s.add(c)
        s.flush()
        s.add(Obligation(circular_id=c.id, summary="Only pending", clause_id="1", page=1, source_quote="q"))
        s.commit()
        eid = c.id
    html = client.get(f"/circulars/{eid}/briefing").text
    assert "Based on 0 of 1 extracted obligations" in html and "No summary has been generated" in html
    assert "No approved high or medium severity gaps" in html and "Only pending" not in html


def test_unknown_circular_and_bad_format(env):
    client, cid, _ = env
    assert client.get("/circulars/9999/briefing").status_code == 404
    assert client.get(f"/circulars/{cid}/briefing", params={"format": "pdf"}).status_code == 400


def test_any_role_can_read_the_briefing(env):
    client, cid, _ = env
    assert client.get(f"/circulars/{cid}/briefing", headers={"X-Role": "head_of_compliance"}).status_code == 200
