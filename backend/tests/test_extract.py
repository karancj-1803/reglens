import json

import pytest

import config
import llm
from extract import classify_deadline, extract_circular
from models import Circular, Obligation, Page

P1 = "4.2(b) Regulated entities shall report cyber incidents to CERT-In within six hours of detection."
P2 = "5.1 The Board shall approve the information security policy by 31 March 2027."


def ob(clause, quote, page, conf=0.9, deadline=None):
    return {"summary": "s", "action": "a", "responsible_function": "IT Security", "deadline": deadline,
            "clause_id": clause, "page": page, "source_quote": quote, "llm_confidence": conf}


@pytest.fixture(autouse=True)
def fake_llm(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "CACHE_DIR", tmp_path)
    monkeypatch.setattr(config, "LLM_PRIMARY", "gemini")
    monkeypatch.setattr(config, "LLM_FALLBACK", "none")
    reply = {"obligations": [
        ob("4.2(b)", "report cyber incidents to CERT-In within six hours of detection", 1,
           deadline="within 6 hours of detection"),
        ob("5.1", "approve the information security policy by 31 March 2027", 2, deadline="2027-03-31"),
        ob("9.9", "Banks must adopt quantum-safe encryption by 2030 without exception", 2, conf=0.95),
    ]}
    monkeypatch.setitem(llm.PROVIDERS, "gemini", lambda s, p: json.dumps(reply))


@pytest.fixture()
def circular(db):
    c = Circular(title="Test", regulator="RBI", file_path="x.pdf", page_count=2)
    c.pages = [Page(page_no=1, text=P1), Page(page_no=2, text=P2)]
    db.add(c)
    db.flush()
    return c


def test_extracts_verifies_and_flags_fabricated_quote(db, circular):
    created = extract_circular(db, circular)
    by_clause = {o.clause_id: o for o in created}
    assert by_clause["4.2(b)"].quote_match == 1.0 and by_clause["4.2(b)"].page == 1
    assert by_clause["5.1"].page == 2
    fake = by_clause["9.9"]
    assert fake.quote_match == 0.0
    assert fake.confidence < 0.6  # high LLM confidence cannot rescue a fabricated quote


def test_every_obligation_has_citation(db, circular):
    for o in extract_circular(db, circular):
        assert o.clause_id and o.page >= 1 and o.source_quote


def test_rerun_does_not_duplicate(db, circular):
    extract_circular(db, circular)
    assert extract_circular(db, circular) == []
    assert db.query(Obligation).count() == 3


def test_clause_id_page_header_stripped():
    from extract import clean_clause_id
    assert clean_clause_id("Page 15 > 20. Controls on Teleworking > (c)") == "20. Controls on Teleworking > (c)"
    assert clean_clause_id("Page 7 of 175 > 6. IT Security Operations Team") == "6. IT Security Operations Team"
    assert clean_clause_id("Para 4.2(b)") == "Para 4.2(b)"
    assert clean_clause_id("Page 3") == "Page 3"  # never return an empty ID


def test_deadline_classification():
    assert classify_deadline("2027-03-31") == ("2027-03-31", "absolute")
    assert classify_deadline("within 6 hours of detection") == ("within 6 hours of detection", "relative")
    assert classify_deadline(None) == (None, "none")
    assert classify_deadline("  ") == (None, "none")
