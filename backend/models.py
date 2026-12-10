"""SQLAlchemy tables (PRD section 8) plus pages, versions and audit hash chain."""
from datetime import datetime, timezone

from sqlalchemy import (DateTime, Float, ForeignKey, Integer, String, Text,
                        create_engine, event)
from sqlalchemy.orm import (DeclarativeBase, Mapped, mapped_column,
                            relationship, sessionmaker)

from config import DB_URL


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Base(DeclarativeBase):
    pass


class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(200), unique=True)
    name: Mapped[str] = mapped_column(String(120), default="")
    role: Mapped[str] = mapped_column(String(30))  # officer | control_owner | head_of_compliance
    password_hash: Mapped[str] = mapped_column(String(300), default="")
    supabase_uid: Mapped[str | None] = mapped_column(String(36), unique=True, nullable=True)
    active: Mapped[bool] = mapped_column(default=True)


class Circular(Base):
    __tablename__ = "circulars"
    id: Mapped[int] = mapped_column(primary_key=True)
    title: Mapped[str] = mapped_column(String(300))
    regulator: Mapped[str] = mapped_column(String(50), default="")
    issue_date: Mapped[str | None] = mapped_column(String(20), nullable=True)
    file_path: Mapped[str] = mapped_column(String(500))
    file_sha256: Mapped[str] = mapped_column(String(64), default="")
    page_count: Mapped[int] = mapped_column(Integer, default=0)
    supersedes_id: Mapped[int | None] = mapped_column(ForeignKey("circulars.id"), nullable=True)  # S2
    summary: Mapped[str | None] = mapped_column(Text, nullable=True)  # FR10
    owner_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)  # NULL = pre-loaded demo data
    pages: Mapped[list["Page"]] = relationship(back_populates="circular", cascade="all, delete-orphan")


class Page(Base):
    __tablename__ = "pages"
    id: Mapped[int] = mapped_column(primary_key=True)
    circular_id: Mapped[int] = mapped_column(ForeignKey("circulars.id"))
    page_no: Mapped[int] = mapped_column(Integer)  # 1-based
    text: Mapped[str] = mapped_column(Text)
    circular: Mapped[Circular] = relationship(back_populates="pages")


class Obligation(Base):
    __tablename__ = "obligations"
    id: Mapped[int] = mapped_column(primary_key=True)
    circular_id: Mapped[int] = mapped_column(ForeignKey("circulars.id"))
    summary: Mapped[str] = mapped_column(Text)
    action: Mapped[str] = mapped_column(Text, default="")
    responsible_function: Mapped[str] = mapped_column(String(100), default="")
    deadline: Mapped[str | None] = mapped_column(String(100), nullable=True)  # ISO date or relative text
    deadline_kind: Mapped[str] = mapped_column(String(20), default="none")  # absolute|relative|none
    clause_id: Mapped[str] = mapped_column(String(100), default="")
    page: Mapped[int] = mapped_column(Integer, default=0)
    source_quote: Mapped[str] = mapped_column(Text, default="")
    llm_confidence: Mapped[float] = mapped_column(Float, default=0.0)
    quote_match: Mapped[float] = mapped_column(Float, default=0.0)
    map_similarity: Mapped[float] = mapped_column(Float, default=0.0)
    confidence: Mapped[float] = mapped_column(Float, default=0.0)
    status: Mapped[str] = mapped_column(String(20), default="pending")  # pending|approved|edited|rejected
    is_synthetic: Mapped[bool] = mapped_column(default=False)  # S1 tripwire injections


class Policy(Base):
    __tablename__ = "policies"
    id: Mapped[int] = mapped_column(primary_key=True)
    title: Mapped[str] = mapped_column(String(200))
    section: Mapped[str] = mapped_column(String(100))
    text: Mapped[str] = mapped_column(Text)
    owner_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)  # NULL = shared sample register


class Control(Base):
    __tablename__ = "controls"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(200))
    description: Mapped[str] = mapped_column(Text)
    owner: Mapped[str] = mapped_column(String(100))
    system: Mapped[str] = mapped_column(String(100), default="")
    policy_id: Mapped[int | None] = mapped_column(ForeignKey("policies.id"), nullable=True)
    owner_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)  # NULL = shared sample register


class Mapping(Base):
    __tablename__ = "mappings"
    id: Mapped[int] = mapped_column(primary_key=True)
    obligation_id: Mapped[int] = mapped_column(ForeignKey("obligations.id"))
    control_id: Mapped[int | None] = mapped_column(ForeignKey("controls.id"), nullable=True)
    policy_id: Mapped[int | None] = mapped_column(ForeignKey("policies.id"), nullable=True)
    similarity: Mapped[float] = mapped_column(Float, default=0.0)
    coverage: Mapped[str] = mapped_column(String(10), default="gap")  # covered|partial|gap
    severity: Mapped[str] = mapped_column(String(10), default="medium")  # high|medium|low
    reason: Mapped[str] = mapped_column(Text, default="")
    overridden: Mapped[bool] = mapped_column(default=False)  # an officer changed control/coverage/severity


class Action(Base):
    __tablename__ = "actions"
    id: Mapped[int] = mapped_column(primary_key=True)
    obligation_id: Mapped[int] = mapped_column(ForeignKey("obligations.id"))
    owner: Mapped[str] = mapped_column(String(100))
    title: Mapped[str] = mapped_column(String(300))
    draft_update: Mapped[str] = mapped_column(Text, default="")
    due_date: Mapped[str | None] = mapped_column(String(20), nullable=True)
    state: Mapped[str] = mapped_column(String(20), default="open")  # open|in_progress|done|needs_rereview
    notes: Mapped[str] = mapped_column(Text, default="")  # implementation notes from the control owner


class AuditLog(Base):
    """Append-only, hash-chained. UPDATE and DELETE are blocked below."""
    __tablename__ = "audit_log"
    id: Mapped[int] = mapped_column(primary_key=True)
    timestamp: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    actor: Mapped[str] = mapped_column(String(100))
    entity: Mapped[str] = mapped_column(String(50))
    entity_id: Mapped[int] = mapped_column(Integer)
    action: Mapped[str] = mapped_column(String(50))
    before_json: Mapped[str] = mapped_column(Text, default="null")
    after_json: Mapped[str] = mapped_column(Text, default="null")
    prev_hash: Mapped[str] = mapped_column(String(64), default="")
    hash: Mapped[str] = mapped_column(String(64), default="")


@event.listens_for(AuditLog, "before_update")
def _block_audit_update(*_):
    raise RuntimeError("audit_log is append-only")


@event.listens_for(AuditLog, "before_delete")
def _block_audit_delete(*_):
    raise RuntimeError("audit_log is append-only")


def create_db_engine(url: str = DB_URL):
    """Build a SQLAlchemy engine with dialect-appropriate pooling and connection args."""
    if url.startswith("sqlite"):
        return create_engine(url, connect_args={"check_same_thread": False})
    return create_engine(
        url,
        # No pool_pre_ping: it costs a full round trip to a remote database before every checkout.
        # Stale connections are avoided by recycling plus TCP keepalives instead.
        pool_recycle=240,
        pool_size=5,
        max_overflow=10,
        connect_args={"keepalives": 1, "keepalives_idle": 30, "keepalives_interval": 10, "keepalives_count": 3},
    )


engine = create_db_engine(DB_URL)
SessionLocal = sessionmaker(bind=engine, expire_on_commit=False)


def init_db() -> None:
    Base.metadata.create_all(engine)
    # create_all never alters an existing table: add columns introduced after the first release.
    with engine.begin() as conn:
        cols = {r[1] for r in conn.exec_driver_sql("PRAGMA table_info(circulars)")} if engine.dialect.name == "sqlite" else set()
        if cols and "owner_id" not in cols:
            conn.exec_driver_sql("ALTER TABLE circulars ADD COLUMN owner_id INTEGER REFERENCES users(id)")
        mcols = {r[1] for r in conn.exec_driver_sql("PRAGMA table_info(mappings)")} if engine.dialect.name == "sqlite" else set()
        if mcols and "overridden" not in mcols:
            conn.exec_driver_sql("ALTER TABLE mappings ADD COLUMN overridden BOOLEAN NOT NULL DEFAULT 0")
        for table in ("policies", "controls"):
            rcols = {r[1] for r in conn.exec_driver_sql(f"PRAGMA table_info({table})")} if engine.dialect.name == "sqlite" else set()
            if rcols and "owner_id" not in rcols:
                conn.exec_driver_sql(f"ALTER TABLE {table} ADD COLUMN owner_id INTEGER REFERENCES users(id)")
        acols = {r[1] for r in conn.exec_driver_sql("PRAGMA table_info(actions)")} if engine.dialect.name == "sqlite" else set()
        if acols and "notes" not in acols:
            conn.exec_driver_sql("ALTER TABLE actions ADD COLUMN notes TEXT NOT NULL DEFAULT ''")
        ucols = {r[1] for r in conn.exec_driver_sql("PRAGMA table_info(users)")} if engine.dialect.name == "sqlite" else set()
        if ucols and "supabase_uid" not in ucols:
            conn.exec_driver_sql("ALTER TABLE users ADD COLUMN supabase_uid VARCHAR(36)")
            conn.exec_driver_sql("CREATE UNIQUE INDEX IF NOT EXISTS ix_users_supabase_uid ON users(supabase_uid)")
