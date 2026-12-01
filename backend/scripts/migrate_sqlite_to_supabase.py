"""One-time migration of data from local SQLite (data/reglens.db) to Supabase PostgreSQL.

Usage (from backend/):
    python scripts/migrate_sqlite_to_supabase.py --target "$DATABASE_URL"
    # Or rely on DATABASE_URL from .env:
    python scripts/migrate_sqlite_to_supabase.py
"""
import argparse
import sys
from datetime import timezone
from pathlib import Path

from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

import audit
import config
from models import (
    Action,
    AuditLog,
    Base,
    Circular,
    Control,
    Mapping,
    Obligation,
    Page,
    Policy,
    User,
    create_db_engine,
)

TABLES_IN_ORDER = [
    User,
    Policy,
    Control,
    Circular,
    Page,
    Obligation,
    Mapping,
    Action,
    AuditLog,
]


def _normalize_url(url: str) -> str:
    if url.startswith("postgres://"):
        return url.replace("postgres://", "postgresql+psycopg://", 1)
    if url.startswith("postgresql://"):
        return url.replace("postgresql://", "postgresql+psycopg://", 1)
    return url


def _copy_row(model, row) -> object:
    data = {col.name: getattr(row, col.name) for col in model.__table__.columns}
    if model is AuditLog and data["timestamp"] is not None and data["timestamp"].tzinfo is None:
        data["timestamp"] = data["timestamp"].replace(tzinfo=timezone.utc)
    return model(**data)


def migrate(sqlite_path: Path, target_url: str) -> None:
    if not sqlite_path.exists():
        raise FileNotFoundError(f"Source SQLite DB not found: {sqlite_path}")
    target_url = _normalize_url(target_url)
    if target_url.startswith("sqlite"):
        raise ValueError("Target URL must be a PostgreSQL/Supabase URL, not SQLite.")

    src_engine = create_db_engine(f"sqlite:///{sqlite_path.as_posix()}")
    dst_engine = create_db_engine(target_url)

    Base.metadata.create_all(dst_engine)

    with Session(src_engine) as src, Session(dst_engine) as dst:
        for model in TABLES_IN_ORDER:
            existing = dst.scalar(select(func.count()).select_from(model))
            if existing:
                print(f"Skipping {model.__tablename__}: target already has {existing} rows.")
                continue

            stmt = select(model)
            if model is Circular:
                # Ensure parent circulars are inserted before circulars that supersede them.
                stmt = stmt.order_by(model.supersedes_id.is_not(None), model.id)
            else:
                stmt = stmt.order_by(model.id)

            rows = src.scalars(stmt).all()
            if not rows:
                print(f"Skipping {model.__tablename__}: 0 rows in source.")
                continue

            dst.add_all([_copy_row(model, r) for r in rows])
            dst.flush()
            print(f"Copied {len(rows)} rows into {model.__tablename__}.")

        # Reset PostgreSQL serial/identity sequences so future inserts get MAX(id) + 1.
        for model in TABLES_IN_ORDER:
            table = model.__tablename__
            dst.execute(
                text(
                    "SELECT setval(pg_get_serial_sequence(:tbl, 'id'), "
                    "COALESCE((SELECT MAX(id) FROM " + table + "), 1), "
                    "(SELECT COUNT(*) > 0 FROM " + table + "))"
                ),
                {"tbl": table},
            )

        dst.commit()

        ok, bad_id = audit.verify_chain(dst)
        if not ok:
            raise RuntimeError(f"Audit log hash chain verification failed at row id={bad_id}")
        print("Audit log hash chain verified (OK).")


def main() -> None:
    parser = argparse.ArgumentParser(description="Migrate RegLens SQLite DB to Supabase PostgreSQL.")
    parser.add_argument(
        "--source",
        type=Path,
        default=config.DATA_DIR / "reglens.db",
        help="Path to source SQLite database (default: data/reglens.db)",
    )
    parser.add_argument(
        "--target",
        default=config.DB_URL,
        help="Target PostgreSQL/Supabase DATABASE_URL (default: config.DB_URL)",
    )
    args = parser.parse_args()
    migrate(args.source, args.target)


if __name__ == "__main__":
    main()
