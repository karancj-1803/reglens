"""Sign-in: password hashing, token integrity and expiry, the global gate, role from token not header."""
import time

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import auth
import config
import main
from models import Base

PW = "correct horse battery"


@pytest.fixture()
def client(monkeypatch):
    monkeypatch.setattr(config, "AUTH_REQUIRED", True)
    monkeypatch.setattr(config, "AUTH_SECRET", "test-secret")
    main._FAILS.clear()
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    Session = sessionmaker(bind=engine, expire_on_commit=False)
    with Session() as s:
        auth.create_user(s, "Officer@Example.com", "Olive Officer", "officer", PW)
        auth.create_user(s, "owner@example.com", "Omar Owner", "control_owner", PW)
        off = auth.create_user(s, "off@example.com", "Gone", "officer", PW)
        off.active = False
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


def login(client, email="officer@example.com", password=PW):
    return client.post("/auth/login", json={"email": email, "password": password})


def bearer(token):
    return {"Authorization": f"Bearer {token}"}


def test_password_hash_roundtrip_and_salting():
    h1, h2 = auth.hash_password(PW), auth.hash_password(PW)
    assert h1 != h2 and PW not in h1
    assert auth.verify_password(PW, h1) and not auth.verify_password("nope", h1)
    assert not auth.verify_password(PW, "garbage")


def test_api_requires_a_token(client):
    assert client.get("/circulars").status_code == 401
    assert client.get("/circulars", headers={"Authorization": "Bearer nonsense"}).status_code == 401
    assert client.get("/health").status_code == 200  # public


def test_login_then_access(client):
    r = login(client, "OFFICER@example.com")  # email is case-insensitive
    assert r.status_code == 200
    body = r.json()
    assert body["user"]["role"] == "officer" and "password" not in str(body)
    assert client.get("/circulars", headers=bearer(body["token"])).status_code == 200
    assert client.get("/auth/me", headers=bearer(body["token"])).json()["email"] == "officer@example.com"


def test_bad_credentials_and_inactive_user(client):
    assert login(client, password="wrong").status_code == 401
    assert login(client, email="nobody@example.com").status_code == 401
    assert login(client, email="off@example.com").status_code == 401


def test_lockout_after_repeated_failures(client):
    for _ in range(5):
        assert login(client, password="wrong").status_code == 401
    assert login(client).status_code == 429  # even the right password is refused while locked


def test_role_comes_from_the_token_not_the_header(client):
    token = login(client, "owner@example.com").json()["token"]
    h = {**bearer(token), "X-Role": "officer"}  # spoof attempt
    assert client.get("/auth/me", headers=h).json()["role"] == "control_owner"
    assert client.post("/diff/apply", json={"old_id": 1, "new_id": 2, "carry_forward": True},
                       headers=h).status_code == 403


def test_tampered_and_expired_tokens_rejected(client):
    token = login(client).json()["token"]
    payload, sig = token.split(".")
    assert client.get("/circulars", headers=bearer(f"{payload}.{sig[:-2]}xx")).status_code == 401
    assert client.get("/circulars", headers=bearer(f"{payload}x.{sig}")).status_code == 401

    real = time.time()
    config_ttl = config.AUTH_TOKEN_TTL_H
    try:
        config.AUTH_TOKEN_TTL_H = -1
        expired = login(client).json()["token"]
    finally:
        config.AUTH_TOKEN_TTL_H = config_ttl
    assert client.get("/circulars", headers=bearer(expired)).status_code == 401
    assert real <= time.time() + 1


def test_deactivated_user_loses_access_immediately(client):
    token = login(client).json()["token"]
    assert client.get("/circulars", headers=bearer(token)).status_code == 200
    db = next(main.app.dependency_overrides[main.get_db]())
    from models import User
    from sqlalchemy import select
    db.scalar(select(User).where(User.email == "officer@example.com")).active = False
    db.commit()
    assert client.get("/circulars", headers=bearer(token)).status_code == 401


def test_demo_accounts_hidden_without_demo_mode(client, monkeypatch):
    monkeypatch.setattr(config, "DEMO_TOOLS", False)
    assert client.get("/auth/demo-accounts").json() == {"accounts": [], "password": ""}
    monkeypatch.setattr(config, "DEMO_TOOLS", True)
    monkeypatch.setattr(config, "SEED_PASSWORD", "x")
    assert len(client.get("/auth/demo-accounts").json()["accounts"]) == 3


def register(client, **kw):
    body = {"name": "New Person", "email": "new@example.com", "password": "longenough1", **kw}
    return client.post("/auth/register", json=body)


def test_register_signs_in_as_read_only_role(client, monkeypatch):
    monkeypatch.setattr(config, "DEMO_TOOLS", False)
    r = register(client, role="officer")  # self-assigned role must be ignored
    assert r.status_code == 200 and r.json()["user"]["role"] == "control_owner"
    assert client.get("/circulars", headers=bearer(r.json()["token"])).status_code == 200
    assert login(client, "new@example.com", "longenough1").status_code == 200


def test_register_validation_and_duplicates(client):
    assert register(client).status_code == 200
    assert register(client).status_code == 409
    assert register(client, email="OFFICER@example.com").status_code == 409  # case-insensitive
    assert register(client, email="not-an-email").status_code == 422
    assert register(client, email="x@example.com", password="short").status_code == 422


def test_first_account_becomes_officer(monkeypatch):
    monkeypatch.setattr(config, "AUTH_REQUIRED", True)
    monkeypatch.setattr(config, "DEMO_TOOLS", False)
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
    try:
        c = TestClient(main.app)
        assert register(c).json()["user"]["role"] == "officer"
        assert register(c, email="two@example.com").json()["user"]["role"] == "control_owner"
    finally:
        main.app.dependency_overrides.clear()


def test_demo_mode_allows_choosing_a_role(client, monkeypatch):
    monkeypatch.setattr(config, "DEMO_TOOLS", True)
    assert register(client, role="head_of_compliance").json()["user"]["role"] == "head_of_compliance"
