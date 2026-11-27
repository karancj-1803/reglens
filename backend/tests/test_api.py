"""End to end: upload PDF -> process -> list obligations -> audit chain, all with a fake LLM."""
import json

import fitz
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import config
import llm
import main
from models import Base

TEXT = ("4.2(b) Regulated entities shall report cyber incidents to CERT-In within six hours of "
        "detection. Further text so the page has enough selectable characters to pass the scan check.")


@pytest.fixture()
def client(tmp_path, monkeypatch):
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    Session = sessionmaker(bind=engine, expire_on_commit=False)

    def override():
        db = Session()
        try:
            yield db
            db.commit()
        finally:
            db.close()

    main.app.dependency_overrides[main.get_db] = override
    monkeypatch.setattr(config, "CIRCULARS_DIR", tmp_path)
    monkeypatch.setattr(config, "CACHE_DIR", tmp_path)
    monkeypatch.setattr(config, "LLM_PRIMARY", "gemini")
    monkeypatch.setattr(config, "LLM_FALLBACK", "none")
    reply = {"obligations": [{
        "summary": "Report incidents", "action": "Report", "responsible_function": "IT Security",
        "deadline": "within 6 hours", "clause_id": "4.2(b)", "page": 1,
        "source_quote": "report cyber incidents to CERT-In within six hours of detection",
        "llm_confidence": 0.9}]}
    monkeypatch.setitem(llm.PROVIDERS, "gemini", lambda s, p: json.dumps(reply))
    yield TestClient(main.app)
    main.app.dependency_overrides.clear()


def pdf_bytes(tmp_path, text):
    p = tmp_path / "src.pdf"
    d = fitz.open()
    d.new_page().insert_textbox(fitz.Rect(50, 50, 550, 780), text, fontsize=11)
    d.save(p)
    d.close()
    return p.read_bytes()


def test_full_phase1_flow(client, tmp_path):
    up = client.post("/circulars", files={"file": ("circ.pdf", pdf_bytes(tmp_path, TEXT), "application/pdf")},
                     data={"title": "Test circular", "regulator": "RBI"})
    assert up.status_code == 200 and up.json()["page_count"] == 1
    cid = up.json()["id"]

    proc = client.post(f"/circulars/{cid}/process")
    assert proc.json()["new_obligations"] == 1

    obs = client.get("/obligations", params={"circular_id": cid}).json()
    assert obs[0]["clause_id"] == "4.2(b)" and obs[0]["page"] == 1
    assert obs[0]["status"] == "pending" and obs[0]["ai_generated_pending_review"]
    assert obs[0]["confidence_breakdown"]["quote_match"] >= 0.5

    assert client.get("/circulars").json()[0]["obligation_count"] == 1
    assert client.get("/audit/verify").json()["ok"] is True
    assert {r["action"] for r in client.get("/audit").json()} == {"ingest", "extract"}


def test_scanned_pdf_rejected_with_422(client, tmp_path):
    r = client.post("/circulars", files={"file": ("scan.pdf", pdf_bytes(tmp_path, ""), "application/pdf")})
    assert r.status_code == 422


def test_non_pdf_rejected(client):
    assert client.post("/circulars", files={"file": ("a.txt", b"hi", "text/plain")}).status_code == 400


def test_offline_cache_miss_returns_503(client, tmp_path, monkeypatch):
    cid = client.post("/circulars", files={"file": ("c.pdf", pdf_bytes(tmp_path, TEXT), "application/pdf")}).json()["id"]
    monkeypatch.setattr(config, "LLM_PRIMARY", "cache_only")
    monkeypatch.setattr(config, "CACHE_DIR", tmp_path / "empty")
    (tmp_path / "empty").mkdir()
    assert client.post(f"/circulars/{cid}/process").status_code == 503
