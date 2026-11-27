import pytest
from sqlalchemy import text

import audit
from models import AuditLog


def test_chain_verifies_and_links(db):
    a = audit.write(db, "officer", "obligation", 1, "approve", {"status": "pending"}, {"status": "approved"})
    b = audit.write(db, "officer", "obligation", 2, "reject", {"status": "pending"}, {"status": "rejected"})
    db.commit()
    assert b.prev_hash == a.hash
    assert audit.verify_chain(db) == (True, None)


def test_tampering_is_detected(db):
    audit.write(db, "officer", "obligation", 1, "approve", None, {"status": "approved"})
    r2 = audit.write(db, "officer", "obligation", 2, "approve", None, {"status": "approved"})
    db.commit()
    # Bypass the ORM guard with raw SQL to simulate someone editing the database file.
    db.execute(text("UPDATE audit_log SET after_json = '{\"status\": \"hacked\"}' WHERE id = :i"), {"i": r2.id})
    db.commit()
    db.expire_all()  # force a re-read, as a fresh session would see the edited file
    ok, bad = audit.verify_chain(db)
    assert ok is False and bad == r2.id


def test_orm_update_and_delete_blocked(db):
    row = audit.write(db, "officer", "obligation", 1, "approve")
    db.commit()
    row.actor = "someone else"
    with pytest.raises(RuntimeError):
        db.flush()
    db.rollback()
    row = db.get(AuditLog, row.id)
    db.delete(row)
    with pytest.raises(RuntimeError):
        db.flush()
