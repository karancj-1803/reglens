"""Mapping, gap analysis and action drafting with a fake LLM and the local TF-IDF embedder."""
import json

import pytest

import config
import embed
import llm
from actions import draft_actions
from mapping import map_and_gap
from models import Action, Circular, Control, Mapping, Obligation, Policy

VAPT_QUOTE = "runs vulnerability assessment and penetration test once a year"


@pytest.fixture(autouse=True)
def offline_setup(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "CACHE_DIR", tmp_path)
    monkeypatch.setattr(config, "EMBED_BACKEND", "tfidf")
    monkeypatch.setattr(config, "LLM_PRIMARY", "gemini")
    monkeypatch.setattr(config, "LLM_FALLBACK", "none")


def install_fake(monkeypatch, mapgap, actions=lambda i: None, severity=None):
    def fake(system, prompt):
        payload = json.loads(prompt.split("\n", 1)[1])
        if "Rate these findings" in prompt:  # anchored severity step; no rater means it returns nothing
            return json.dumps({"ratings": [r for r in map(severity, payload) if r] if severity else []})
        if "Analyse these obligations" in prompt:
            return json.dumps({"results": [r for r in map(mapgap, payload) if r]})
        return json.dumps({"actions": [a for a in map(actions, payload) if a]})
    monkeypatch.setitem(llm.PROVIDERS, "gemini", fake)


@pytest.fixture()
def world(db):
    pol = Policy(title="Vulnerability & Audit Policy", section="VA-1 Testing",
                 text="VAPT of internet-facing systems is performed annually by an internal team.")
    db.add(pol)
    db.flush()
    c1 = Control(name="Annual VAPT", description=f"Internal team {VAPT_QUOTE}.", owner="IT Security", policy_id=pol.id)
    c2 = Control(name="Privacy notice", description="Notice shown at collection.", owner="Data Protection Office")
    db.add_all([c1, c2])
    circ = Circular(title="T", regulator="IRDAI", file_path="x.pdf", page_count=1)
    db.add(circ)
    db.flush()
    mk = lambda s, q, **kw: Obligation(circular_id=circ.id, summary=s, source_quote=q, clause_id="1", page=1,
                                       llm_confidence=0.9, quote_match=1.0, confidence=0.76, **kw)
    o1 = mk("Perform VAPT every six months", "VAPT shall be done every six months")
    o2 = mk("Report incidents to the regulator", "report incidents to IRDAI", deadline="2026-12-10",
            deadline_kind="absolute")
    db.add_all([o1, o2])
    db.flush()
    return {"circ": circ, "c1": c1, "c2": c2, "o1": o1, "o2": o2}


def item_for(payload_item, **over):
    base = {"obligation_id": payload_item["obligation_id"], "best_control_id": None, "coverage": "gap",
            "severity": "low", "reason": "No control."}
    return {**base, **over}


def test_tfidf_ranks_relevant_control_first():
    sims, backend = embed.similarity(["vulnerability assessment penetration testing every six months"],
                                     ["Privacy notice shown at collection", "Annual VAPT penetration test"])
    assert backend == "tfidf" and sims[0, 1] > sims[0, 0]


def test_onnx_skipped_when_model_files_missing(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "EMBED_BACKEND", "auto")
    monkeypatch.setattr(config, "MODEL_DIR", tmp_path / "no-model-here")
    monkeypatch.setattr(config, "LLM_PRIMARY", "cache_only")  # also rules out a live Gemini call
    sims, backend = embed.similarity(["penetration testing"], ["Annual VAPT penetration test"])
    assert backend == "tfidf" and sims.shape == (1, 1)


def test_model_found_at_top_level_or_in_the_onnx_subfolder(tmp_path, monkeypatch):
    """A full Hugging Face clone keeps model.onnx in onnx/; a hand-copied model keeps it at the top."""
    monkeypatch.setattr(config, "MODEL_DIR", tmp_path)
    assert not embed.onnx_available()  # nothing there
    (tmp_path / "onnx").mkdir()
    (tmp_path / "onnx" / "model.onnx").write_bytes(b"x")
    assert not embed.onnx_available()  # the tokenizer is also required
    (tmp_path / "tokenizer.json").write_text("{}")
    assert embed.onnx_available() and embed._model_file() == tmp_path / "onnx" / "model.onnx"
    (tmp_path / "model.onnx").write_bytes(b"y")
    assert embed._model_file() == tmp_path / "model.onnx"  # the top-level file wins


@pytest.mark.skipif(not embed.onnx_available(), reason="MiniLM model files not downloaded to data/models")
def test_onnx_minilm_ranks_semantically(monkeypatch):
    monkeypatch.setattr(config, "EMBED_BACKEND", "onnx")
    sims, backend = embed.similarity(
        ["Report cyber incidents to the regulator within six hours"],
        ["Privacy notice shown at data collection", "Incidents are escalated and reported to CERT-In and the regulator"])
    assert backend == "onnx" and sims[0, 1] > sims[0, 0]
    assert abs(float(embed._onnx_embed(["x"]).dot(embed._onnx_embed(["x"]).T)[0, 0]) - 1.0) < 1e-6


def test_partial_match_stores_mapping_and_updates_confidence(db, world, monkeypatch):
    c1 = world["c1"]
    install_fake(monkeypatch, lambda i: item_for(
        i, best_control_id=c1.id if i["obligation_id"] == world["o1"].id else None,
        coverage="partial" if i["obligation_id"] == world["o1"].id else "gap", severity="medium",
        reason=f'Control "{VAPT_QUOTE}" but misses six-monthly frequency.'))
    stats = map_and_gap(db, world["circ"].id)
    assert stats["analysed"] == 2 and stats["partial"] == 1 and stats["gap"] == 1
    m1 = db.query(Mapping).filter_by(obligation_id=world["o1"].id).one()
    assert m1.control_id == c1.id and m1.coverage == "partial" and m1.similarity > 0
    assert world["o1"].map_similarity == m1.similarity
    assert world["o1"].confidence > 0.76  # mapping similarity now contributes


def test_unmatched_is_high_gap_and_deadline_rule_applies(db, world, monkeypatch):
    install_fake(monkeypatch, lambda i: item_for(i, best_control_id=9999, coverage="covered"))  # not a candidate
    map_and_gap(db, world["circ"].id)
    m2 = db.query(Mapping).filter_by(obligation_id=world["o2"].id).one()
    assert m2.control_id is None and m2.coverage == "gap" and m2.severity == "high"
    assert m2.similarity == 0.0
    m1 = db.query(Mapping).filter_by(obligation_id=world["o1"].id).one()
    assert m1.control_id is None and m1.similarity == 0.0
    assert world["o1"].map_similarity > 0  # a confident gap is not penalised as low confidence


def test_anchored_rater_sets_severity_and_rules_still_raise(db, world, monkeypatch):
    c1 = world["c1"]
    install_fake(monkeypatch, lambda i: item_for(i, best_control_id=c1.id, coverage="partial", severity="high",
                                                 reason=f'"{VAPT_QUOTE}" lacks six-monthly.'),
                 severity=lambda i: {"obligation_id": i["obligation_id"], "severity": "low"})
    stats = map_and_gap(db, world["circ"].id)
    assert stats["severity"] == {"rated": 2, "fallback": 0}
    m1 = db.query(Mapping).filter_by(obligation_id=world["o1"].id).one()
    assert m1.severity == "low"  # the rater overrides the mapping call's "high"; no rule applies
    m2 = db.query(Mapping).filter_by(obligation_id=world["o2"].id).one()
    assert m2.severity == "medium"  # low raised one level by the deadline within 30 days


def test_missing_rating_falls_back_to_mapping_severity(db, world, monkeypatch):
    install_fake(monkeypatch, lambda i: item_for(i, best_control_id=world["c1"].id, coverage="partial",
                                                 severity="high", reason=f'"{VAPT_QUOTE}" partial.'))
    stats = map_and_gap(db, world["circ"].id)
    assert stats["severity"] == {"rated": 0, "fallback": 2}
    assert db.query(Mapping).filter_by(obligation_id=world["o1"].id).one().severity == "high"


def test_covered_without_control_quote_is_downgraded(db, world, monkeypatch):
    install_fake(monkeypatch, lambda i: item_for(i, best_control_id=world["c1"].id, coverage="covered",
                                                 severity="low", reason="Looks fine."))
    map_and_gap(db, world["circ"].id)
    assert db.query(Mapping).filter_by(coverage="covered").count() == 0
    assert db.query(Mapping).filter_by(coverage="partial").count() == 2


def test_skipped_obligation_gets_manual_review_row(db, world, monkeypatch):
    skip = world["o2"].id
    install_fake(monkeypatch, lambda i: None if i["obligation_id"] == skip else item_for(i))
    stats = map_and_gap(db, world["circ"].id)
    assert stats["unanalysed"] == 1
    m = db.query(Mapping).filter_by(obligation_id=skip).one()
    assert "manual review" in m.reason.lower() and m.coverage == "gap"


def test_rerun_does_not_duplicate_and_limit_works(db, world, monkeypatch):
    install_fake(monkeypatch, lambda i: item_for(i))
    assert map_and_gap(db, world["circ"].id, limit=1)["analysed"] == 1
    assert map_and_gap(db, world["circ"].id)["analysed"] == 1  # only the remaining one
    assert map_and_gap(db, world["circ"].id)["analysed"] == 0
    assert db.query(Mapping).count() == 2


def test_actions_constrain_owner_to_register(db, world, monkeypatch):
    c1 = world["c1"]
    install_fake(monkeypatch,
                 lambda i: item_for(i, best_control_id=c1.id if i["obligation_id"] == world["o1"].id else None,
                                    coverage="partial" if i["obligation_id"] == world["o1"].id else "gap",
                                    severity="medium", reason=f'"{VAPT_QUOTE}" lacks six-monthly.'),
                 lambda i: {"obligation_id": i["obligation_id"], "title": "Do the thing",
                            "owner": "Chief Wizard", "draft_update": "AMEND VA-1 Testing: ..."})
    map_and_gap(db, world["circ"].id)
    stats = draft_actions(db, world["circ"].id)
    assert stats["drafted"] == 2 and stats["owner_corrected"] == 2
    a1 = db.query(Action).filter_by(obligation_id=world["o1"].id).one()
    assert a1.owner == "IT Security"  # invented owner replaced by the matched control's owner
    a2 = db.query(Action).filter_by(obligation_id=world["o2"].id).one()
    assert a2.owner in {"IT Security", "Data Protection Office", "Unassigned"}  # never the invented one
    assert a2.due_date == "2026-12-10" and a2.state == "open"


def test_valid_owner_kept_and_covered_gets_no_action(db, world, monkeypatch):
    install_fake(monkeypatch,
                 lambda i: item_for(i, best_control_id=world["c1"].id,
                                    coverage="covered" if i["obligation_id"] == world["o1"].id else "gap",
                                    reason=f'"{VAPT_QUOTE}"'),
                 lambda i: {"obligation_id": i["obligation_id"], "title": "T", "owner": "data protection office",
                            "draft_update": "NEW SECTION: x"})
    map_and_gap(db, world["circ"].id)
    stats = draft_actions(db, world["circ"].id)
    assert stats["drafted"] == 1 and stats["owner_corrected"] == 0
    assert db.query(Action).one().owner == "Data Protection Office"  # case-insensitive match to the register
    assert draft_actions(db, world["circ"].id)["drafted"] == 0  # idempotent
