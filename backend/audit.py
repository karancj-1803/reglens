"""Single writer for the append-only, hash-chained audit log.

Every state change in the app must go through write(). verify_chain() recomputes
every hash so tampering with any historical row is detectable.
"""
import hashlib
import json
from datetime import timezone

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from models import AuditLog


_AUDIT_LOCK_KEY = 918273645


def _digest(prev_hash: str, row: AuditLog) -> str:
    ts = row.timestamp.astimezone(timezone.utc).replace(tzinfo=None) if row.timestamp.tzinfo else row.timestamp
    payload = json.dumps(
        [prev_hash, ts.isoformat(), row.actor, row.entity, row.entity_id,
         row.action, row.before_json, row.after_json], sort_keys=True)
    return hashlib.sha256(payload.encode()).hexdigest()


def write(db: Session, actor: str, entity: str, entity_id: int, action: str,
          before: object = None, after: object = None) -> AuditLog:
    if db.bind is not None and db.bind.dialect.name == "postgresql":
        db.execute(text("SELECT pg_advisory_xact_lock(:key)"), {"key": _AUDIT_LOCK_KEY})
    last = db.scalars(select(AuditLog).order_by(AuditLog.id.desc()).limit(1)).first()
    row = AuditLog(actor=actor, entity=entity, entity_id=entity_id, action=action,
                   before_json=json.dumps(before, default=str, sort_keys=True),
                   after_json=json.dumps(after, default=str, sort_keys=True),
                   prev_hash=last.hash if last else "")
    # Timestamp must be fixed before hashing; default fires only at flush.
    from models import utcnow
    row.timestamp = utcnow()
    row.hash = _digest(row.prev_hash, row)
    db.add(row)
    db.flush()
    return row


def verify_chain(db: Session) -> tuple[bool, int | None]:
    """Returns (ok, first_bad_row_id)."""
    prev = ""
    for row in db.scalars(select(AuditLog).order_by(AuditLog.id)):
        if row.prev_hash != prev or row.hash != _digest(prev, row):
            return False, row.id
        prev = row.hash
    return True, None
