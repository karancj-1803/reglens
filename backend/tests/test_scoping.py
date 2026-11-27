"""Each user sees only their own circulars; demo data is visible only to the seeded demo accounts."""
import pymupdf
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import auth
import config
import main
from models import Base, Circular, Obligation

PW = "longenough1"


def pdf_bytes(text="4.2 Regulated entities shall report incidents within six hours of detection. " * 12):
    d = pymupdf.open()
    d.new_page().insert_textbox(pymupdf.Rect(50, 50, 550, 780), text, fontsize=11)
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
        auth.create_user(s, "alice@example.com", "Alice", "officer", PW)
        auth.create_user(s, "bob@example.com", "Bob", "officer", PW)
        auth.create_user(s, "officer@reglens.local", "Demo Officer", "officer", PW)
        legacy = Circular(title="Demo circular", regulator="RBI", file_path="x.pdf", page_count=1)  # owner NULL
        s.add(legacy)
        s.flush()
        s.add(Obligation(circular_id=legacy.id, summary="Demo obligation", source_quote="q", page=1))
        s.commit()
        legacy_id = legacy.id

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

    yield client, token, legacy_id
    main.app.dependency_overrides.clear()


def upload(client, headers, name="c.pdf"):
    r = client.post("/circulars", files={"file": (name, pdf_bytes(), "application/pdf")}, headers=headers)
    assert r.status_code == 200, r.text
    return r.json()["id"]


def test_new_user_starts_empty_and_sees_only_own_uploads(env):
    client, token, _ = env
    alice, bob = token("alice@example.com"), token("bob@example.com")
    assert client.get("/circulars", headers=alice).json() == []
    assert client.get("/obligations", headers=alice).json() == []
    assert client.get("/dashboard", headers=alice).json()["totals"]["obligations"] == 0
    cid = upload(client, alice)
    assert [c["id"] for c in client.get("/circulars", headers=alice).json()] == [cid]
    assert client.get("/circulars", headers=bob).json() == []


def test_other_users_circular_is_not_reachable(env):
    client, token, _ = env
    alice, bob = token("alice@example.com"), token("bob@example.com")
    cid = upload(client, alice)
    for method, path in [("post", f"/circulars/{cid}/process"), ("post", f"/circulars/{cid}/analyze"),
                         ("post", f"/circulars/{cid}/summary")]:
        assert getattr(client, method)(path, headers=bob).status_code == 404
        assert getattr(client, method)(path, headers=alice).status_code != 404


def test_same_filename_does_not_collide(env):
    client, token, _ = env
    a = upload(client, token("alice@example.com"), "same.pdf")
    b = upload(client, token("bob@example.com"), "same.pdf")
    from pathlib import Path
    db = next(main.app.dependency_overrides[main.get_db]())
    paths = {db.get(Circular, i).file_path for i in (a, b)}
    assert len(paths) == 2 and all(Path(p).is_file() for p in paths)


def test_demo_data_only_for_seeded_demo_accounts(env, monkeypatch):
    client, token, legacy_id = env
    demo = token("officer@reglens.local")
    assert [c["id"] for c in client.get("/circulars", headers=demo).json()] == [legacy_id]
    assert client.get("/circulars", headers=token("alice@example.com")).json() == []
    assert client.get("/obligations", headers=token("alice@example.com")).json() == []
    monkeypatch.setattr(config, "DEMO_TOOLS", False)  # demo mode off: nobody sees the legacy rows
    assert client.get("/circulars", headers=demo).json() == []


def test_audit_log_is_scoped(env):
    client, token, _ = env
    alice, bob = token("alice@example.com"), token("bob@example.com")
    upload(client, alice)
    assert any(r["action"] == "ingest" for r in client.get("/audit", headers=alice).json())
    assert client.get("/audit", headers=bob).json() == []
