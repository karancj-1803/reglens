"""FastAPI entrypoint. Endpoints are added phase by phase (see IMPLEMENTATION_PLAN.md)."""
import csv
import io
import json
import re
import time
import uuid
from collections import Counter
from datetime import date
from contextlib import asynccontextmanager
from pathlib import Path

import pymupdf
from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Request, Response, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.orm import Session

import audit
import auth
import config
import storage
from actions import draft_actions
from extract import classify_deadline, extract_circular
from ingest import ScannedPdfError, parse_pdf, parse_pdf_bytes, sha256_bytes, sha256_file
from llm import CacheMiss, LLMError
from mapping import map_and_gap
from priority import priority
from models import (Action, AuditLog, Circular, Control, Mapping, Obligation, Page, Policy,
                    SessionLocal, User, init_db)
from schemas import (ActionPatch, BulkReview, ControlIn, ControlPatch, DiffApply, DpdpScanBody, LoginBody,
                     ObligationPatch, PolicyChatBody, PolicyIn, PolicyPatch, RegisterBody)
import briefing
import registers
import diff as diffmod
import dpdp_scanner
import policy_chat
import tripwire
from summary import summarise
from verify import needs_careful_review

ROLES = set(auth.ROLES)
PUBLIC_PATHS = {"/health", "/auth/login", "/auth/register", "/auth/demo-accounts"}


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    with SessionLocal() as db:
        auth.seed_users(db)
        db.commit()
    yield


def get_db():
    db = SessionLocal()
    try:
        yield db
        db.commit()
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


def require_auth(request: Request, authorization: str = Header(default=""), db: Session = Depends(get_db)) -> None:
    """Global gate: every route except PUBLIC_PATHS needs a valid bearer token (unless AUTH_REQUIRED=0)."""
    if not config.AUTH_REQUIRED or request.method == "OPTIONS" or request.url.path in PUBLIC_PATHS:
        return
    scheme, _, token = authorization.partition(" ")
    user = auth.user_for_token(db, token) if scheme.lower() == "bearer" and token else None
    if user is None:
        raise HTTPException(401, "Sign in required", headers={"WWW-Authenticate": "Bearer"})
    request.state.user = user


app = FastAPI(title="RegLens", version="0.1.0", lifespan=lifespan, dependencies=[Depends(require_auth)])
app.add_middleware(CORSMiddleware, allow_origins=config.CORS_ORIGINS,
                   allow_methods=["*"], allow_headers=["*"])


def get_role(request: Request, x_role: str = Header(default="officer")) -> str:
    """The signed-in user's role. The X-Role header is honoured only when auth is switched off."""
    user = getattr(request.state, "user", None)
    if user is not None:
        return user.role
    if config.AUTH_REQUIRED:
        raise HTTPException(401, "Sign in required")
    if x_role not in ROLES:
        raise HTTPException(400, f"X-Role must be one of {sorted(ROLES)}")
    return x_role


DEMO_EMAILS = {e for e, _, _ in auth.SEED_USERS}


def visible_circular_ids(request: Request, db: Session) -> list[int] | None:
    """Circulars the signed-in user may see: their own uploads. The pre-loaded demo circulars (no owner)
    are visible only to the seeded demo accounts, in demo mode. None means no restriction (auth off)."""
    user = getattr(request.state, "user", None)
    if user is None:
        return None
    memo = getattr(request.state, "visible_ids", None)  # one request, one lookup
    if memo is not None:
        return memo
    cond = Circular.owner_id == user.id
    if config.DEMO_TOOLS and user.email in DEMO_EMAILS:
        cond = or_(cond, Circular.owner_id.is_(None))
    request.state.visible_ids = list(db.scalars(select(Circular.id).where(cond)))
    return request.state.visible_ids


def require_circular(db: Session, request: Request, circular_id: int) -> Circular:
    circ = db.get(Circular, circular_id)
    ids = visible_circular_ids(request, db)
    if not circ or (ids is not None and circular_id not in ids):
        raise HTTPException(404, "Circular not found")  # 404, not 403: do not reveal that it exists
    return circ


def require_obligation(db: Session, request: Request, obligation_id: int) -> Obligation:
    o = db.get(Obligation, obligation_id)
    ids = visible_circular_ids(request, db)
    if not o or (ids is not None and o.circular_id not in ids):
        raise HTTPException(404, "Obligation not found")
    return o


# Failed sign-ins per email, in memory: 5 misses lock that email for 5 minutes (single-process dev server).
_FAILS: dict[str, list[float]] = {}
_LOCK_AFTER, _LOCK_WINDOW_S = 5, 300


@app.post("/auth/login")
def login(body: LoginBody, db: Session = Depends(get_db)):
    key = body.email.strip().lower()
    now = time.time()
    recent = [t for t in _FAILS.get(key, []) if now - t < _LOCK_WINDOW_S]
    if len(recent) >= _LOCK_AFTER:
        raise HTTPException(429, "Too many failed attempts. Try again in a few minutes.")
    user = auth.authenticate(db, body.email, body.password)
    if user is None:
        _FAILS[key] = recent + [now]
        raise HTTPException(401, "Incorrect email or password")
    _FAILS.pop(key, None)
    return {"token": auth.make_token(user), "user": auth.public(user)}


@app.post("/auth/register")
def register(body: RegisterBody, db: Session = Depends(get_db)):
    """Self-service signup. Roles are never self-assigned outside demo mode: the very first account
    becomes the Compliance Officer (bootstrap), every later one is a read-only Control Owner."""
    email = body.email.strip().lower()
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
        raise HTTPException(422, "Enter a valid email address")
    if db.scalar(select(User.id).where(User.email == email)) is not None:
        raise HTTPException(409, "An account with this email already exists. Sign in instead.")
    if config.DEMO_TOOLS and body.role in ROLES:
        role = body.role
    elif db.scalar(select(User.id).limit(1)) is None:
        role = "officer"
    else:
        role = "control_owner"
    user = auth.create_user(db, email, body.name.strip(), role, body.password)
    return {"token": auth.make_token(user), "user": auth.public(user)}


@app.get("/auth/me")
def me(request: Request, role: str = Depends(get_role)):
    user = getattr(request.state, "user", None)
    return auth.public(user) if user else {"id": 0, "email": "", "name": "", "role": role}


@app.get("/auth/demo-accounts")
def demo_accounts():
    """Demo mode only: lets the sign-in page offer one-click role accounts. Empty when DEMO_TOOLS=0."""
    if not (config.DEMO_TOOLS and config.SEED_PASSWORD):
        return {"accounts": [], "password": ""}
    return {"accounts": [{"email": e, "name": n, "role": r} for e, n, r in auth.SEED_USERS],
            "password": config.SEED_PASSWORD}


@app.get("/health")
def health():
    return {"status": "ok", "llm_primary": config.LLM_PRIMARY,
            "gemini_key": bool(config.GEMINI_API_KEY), "groq_key": bool(config.GROQ_API_KEY)}


@app.get("/policy-chat/policies")
def policy_chat_policies(request: Request, db: Session = Depends(get_db)):
    """Policy titles the chatbot can be restricted to (the caller's own register, else the sample)."""
    return {"policies": policy_chat.policy_titles(db, _register_scope(request, db))}


@app.post("/policy-chat")
def policy_chat_reply(request: Request, body: PolicyChatBody, db: Session = Depends(get_db)):
    """FR12: multi-turn answer grounded only in the approved policy handbook.
    Returns {reply, refused, citations[{policy_id, title, section, snippet, score}], mode}."""
    scope = _register_scope(request, db)
    if body.policy and body.policy not in policy_chat.policy_titles(db, scope):
        raise HTTPException(422, "Unknown policy")
    return policy_chat.answer(db, body.message.strip(), body.history, body.policy, scope)


@app.get("/dpdp-scan/sample")
def dpdp_sample():
    """FR13: the bundled sample database the scanner runs against (tables, column and row counts)."""
    return dpdp_scanner.sample_overview()


@app.post("/dpdp-scan")
def dpdp_scan(body: DpdpScanBody):
    """FR13: scan the sample database for DPDP-relevant personal data. Findings carry reasons, never raw values."""
    try:
        return dpdp_scanner.scan(body.tables)
    except ValueError as e:
        raise HTTPException(422, str(e))


def _ob_dict(o: Obligation) -> dict:
    return {
        "id": o.id, "circular_id": o.circular_id, "summary": o.summary, "action": o.action,
        "responsible_function": o.responsible_function, "deadline": o.deadline,
        "deadline_kind": o.deadline_kind, "clause_id": o.clause_id, "page": o.page,
        "source_quote": o.source_quote, "status": o.status, "confidence": o.confidence,
        "confidence_breakdown": {"llm": o.llm_confidence, "quote_match": o.quote_match,
                                 "map_similarity": o.map_similarity},
        "needs_careful_review": needs_careful_review(o.confidence),
        "ai_generated_pending_review": o.status == "pending",
        "is_synthetic": o.is_synthetic,
    }


@app.post("/circulars")
def upload_circular(request: Request, file: UploadFile = File(...), title: str = Form(""), regulator: str = Form(""),
                    issue_date: str = Form(""), db: Session = Depends(get_db),
                    role: str = Depends(get_role)):
    if not (file.filename or "").lower().endswith(".pdf"):
        raise HTTPException(400, "Upload a .pdf file")
    raw = file.file.read()
    try:
        pages = parse_pdf_bytes(raw)
    except ScannedPdfError as e:
        raise HTTPException(422, str(e))
    user = getattr(request.state, "user", None)
    obj_name = f"{uuid.uuid4().hex[:8]}_{Path(file.filename).name}"
    if storage.is_supabase_storage_enabled():
        obj_key = f"{user.id if user else 'shared'}/{obj_name}"
        try:
            stored_path = storage.upload_pdf(obj_key, raw)
        except RuntimeError as e:
            raise HTTPException(502, str(e))
    else:
        dest = config.CIRCULARS_DIR / obj_name
        dest.write_bytes(raw)
        stored_path = str(dest)
    circ = Circular(title=title or Path(file.filename).stem, regulator=regulator, issue_date=issue_date or None,
                    file_path=stored_path, file_sha256=sha256_bytes(raw), page_count=len(pages),
                    owner_id=user.id if user else None)
    circ.pages = [Page(page_no=n, text=t) for n, t in pages]
    db.add(circ)
    db.flush()
    audit.write(db, role, "circular", circ.id, "ingest", None,
                {"title": circ.title, "pages": circ.page_count, "sha256": circ.file_sha256})
    return {"id": circ.id, "title": circ.title, "page_count": circ.page_count}


def _register_stale(db: Session, c: Circular) -> bool:
    """True when the circular's owner changed their register after the circular was last analysed, so its
    mappings may no longer reflect the register."""
    last = db.scalar(select(func.max(AuditLog.id)).where(
        AuditLog.entity == "circular", AuditLog.entity_id == c.id, AuditLog.action.in_(["analyze", "reanalyze"])))
    if last is None:
        return False
    reg = db.scalar(select(func.max(AuditLog.id)).where(AuditLog.entity == "register", AuditLog.entity_id == (c.owner_id or 0)))
    return bool(reg and reg > last)


@app.get("/circulars")
def list_circulars(request: Request, db: Session = Depends(get_db)):
    ids = visible_circular_ids(request, db)
    counts = dict(db.execute(select(Obligation.circular_id, func.count()).group_by(Obligation.circular_id)).all())
    mapped = dict(db.execute(select(Obligation.circular_id, func.count())
                             .join(Mapping, Mapping.obligation_id == Obligation.id)
                             .group_by(Obligation.circular_id)).all())
    pending = dict(db.execute(select(Obligation.circular_id, func.count()).where(Obligation.status == "pending")
                              .group_by(Obligation.circular_id)).all())
    return [{"id": c.id, "title": c.title, "regulator": c.regulator, "issue_date": c.issue_date,
             "page_count": c.page_count, "obligation_count": counts.get(c.id, 0),
             "register_stale": _register_stale(db, c),
             "analysed_count": mapped.get(c.id, 0), "pending_count": pending.get(c.id, 0),
             "summary": json.loads(c.summary) if c.summary else None}
            for c in db.scalars(select(Circular).where(*([Circular.id.in_(ids)] if ids is not None else [])).order_by(Circular.id))]


@app.delete("/circulars/{circular_id}")
def delete_circular(request: Request, circular_id: int, db: Session = Depends(get_db), role: str = Depends(get_role)):
    circ = require_circular(db, request, circular_id)
    ob_ids = list(db.scalars(select(Obligation.id).where(Obligation.circular_id == circular_id)))
    if ob_ids:
        db.execute(delete(Action).where(Action.obligation_id.in_(ob_ids)))
        db.execute(delete(Mapping).where(Mapping.obligation_id.in_(ob_ids)))
        db.execute(delete(Obligation).where(Obligation.circular_id == circular_id))
    db.execute(update(Circular).where(Circular.supersedes_id == circular_id).values(supersedes_id=None))
    file_path = circ.file_path
    title = circ.title
    sha = circ.file_sha256
    db.delete(circ)
    db.flush()
    other_refs = db.scalar(select(func.count()).select_from(Circular).where(Circular.file_path == file_path))
    if file_path and not other_refs:
        if file_path.startswith(storage.SUPABASE_PREFIX):
            try:
                storage.delete_pdf(file_path)
            except RuntimeError:
                pass
        else:
            Path(file_path).unlink(missing_ok=True)
    audit.write(db, role, "circular", circular_id, "delete", {"title": title, "sha256": sha}, None)
    return {"deleted": circular_id}


@app.post("/circulars/{circular_id}/summary")
def summarise_circular(request: Request, circular_id: int, db: Session = Depends(get_db), role: str = Depends(get_role)):
    circ = require_circular(db, request, circular_id)
    try:
        points = summarise(db, circ)
    except CacheMiss as e:
        raise HTTPException(503, f"Offline and not cached: {e}")
    except (LLMError, ValueError) as e:
        raise HTTPException(502, f"Summary failed: {e}")
    audit.write(db, role, "circular", circ.id, "summarise", None, {"points": len(points)})
    return {"circular_id": circ.id, "summary": points}


@app.get("/circulars/{circular_id}/briefing")
def circular_briefing(request: Request, circular_id: int, format: str = "html", db: Session = Depends(get_db)):
    """Two-page executive briefing for a CRO or Board committee. Read-only, no LLM: it aggregates findings the
    officer approved or edited. format=html is print-ready (Save as PDF); format=md downloads Markdown."""
    circ = require_circular(db, request, circular_id)
    if format not in ("html", "md"):
        raise HTTPException(400, "format must be html or md")
    data = briefing.collect(db, circ)
    if format == "md":
        return Response(briefing.render_markdown(data), media_type="text/markdown; charset=utf-8",
                        headers={"Content-Disposition": f'attachment; filename="reglens_briefing_{circ.id}.md"'})
    return Response(briefing.render_html(data), media_type="text/html; charset=utf-8")


@app.post("/circulars/{circular_id}/process")
def process_circular(request: Request, circular_id: int, first_page: int = 1, last_page: int | None = None,
                     db: Session = Depends(get_db), role: str = Depends(get_role)):
    circ = require_circular(db, request, circular_id)
    try:
        created = extract_circular(db, circ, first_page=first_page, last_page=last_page)
    except CacheMiss as e:
        raise HTTPException(503, f"Offline and not cached: {e}")
    except LLMError as e:
        raise HTTPException(502, f"LLM failed: {e}")
    audit.write(db, role, "circular", circ.id, "extract", None, {"new_obligations": len(created)})
    return {"circular_id": circ.id, "new_obligations": len(created),
            "low_confidence": sum(needs_careful_review(o.confidence) for o in created)}


def _enrich(db: Session, obs: list[Obligation]) -> list[dict]:
    """Attach mapping, matched control and drafted action to each obligation dict."""
    ids = [o.id for o in obs]
    maps = {m.obligation_id: m for m in db.scalars(select(Mapping).where(Mapping.obligation_id.in_(ids)))}
    acts = {a.obligation_id: a for a in db.scalars(select(Action).where(Action.obligation_id.in_(ids)))}
    controls = {c.id: c for c in db.scalars(select(Control))}
    policies = {p.id: p for p in db.scalars(select(Policy))}
    circulars = {c.id: c for c in db.scalars(select(Circular))}
    out = []
    for o in obs:
        d, m, a = _ob_dict(o), maps.get(o.id), acts.get(o.id)
        circ = circulars.get(o.circular_id)
        d["circular"] = {"id": circ.id, "title": circ.title, "regulator": circ.regulator} if circ else None
        c, p = (controls.get(m.control_id) if m else None), (policies.get(m.policy_id) if m else None)
        d["mapping"] = None if not m else {
            "coverage": m.coverage, "severity": m.severity, "reason": m.reason, "similarity": m.similarity,
            "overridden": bool(m.overridden),
            "control": {"id": c.id, "name": c.name, "owner": c.owner} if c else None,
            "policy": {"title": p.title, "section": p.section} if p else None}
        d["priority"] = None if not m else priority(m.severity, m.coverage, o.deadline, o.deadline_kind)
        # Named drafted_action so it cannot overwrite the obligation's own "action" text field.
        d["drafted_action"] = None if not a else {
            "id": a.id, "title": a.title, "owner": a.owner, "draft_update": a.draft_update,
            "due_date": a.due_date, "state": a.state}
        out.append(d)
    return out


@app.get("/obligations")
def list_obligations(request: Request, circular_id: int | None = None, status: str | None = None,
                     coverage: str | None = None, severity: str | None = None,
                     sort: str = "confidence", db: Session = Depends(get_db)):
    """sort=confidence (default, lowest first so doubtful findings reach the officer first) or priority."""
    q = select(Obligation)
    ids = visible_circular_ids(request, db)
    if ids is not None:
        q = q.where(Obligation.circular_id.in_(ids))
    if circular_id:
        q = q.where(Obligation.circular_id == circular_id)
    if status:
        q = q.where(Obligation.status == status)
    rows = _enrich(db, db.scalars(q.order_by(Obligation.confidence, Obligation.id)).all())  # low confidence first
    if coverage:
        rows = [r for r in rows if r["mapping"] and r["mapping"]["coverage"] == coverage]
    if severity:
        rows = [r for r in rows if r["mapping"] and r["mapping"]["severity"] == severity]
    if sort == "priority":
        rows.sort(key=lambda r: -(r["priority"]["score"] if r["priority"] else -1))
    return rows


@app.get("/obligations/{obligation_id}")
def get_obligation(request: Request, obligation_id: int, db: Session = Depends(get_db)):
    o = require_obligation(db, request, obligation_id)
    if not o:
        raise HTTPException(404, "Obligation not found")
    return _enrich(db, [o])[0]


EDITABLE = ("summary", "action", "responsible_function", "deadline")


def _snapshot(o: Obligation) -> dict:
    return {"status": o.status, "summary": o.summary, "action": o.action,
            "responsible_function": o.responsible_function, "deadline": o.deadline}


def _mapping_snapshot(m: Mapping | None) -> dict | None:
    return None if m is None else {"control_id": m.control_id, "coverage": m.coverage, "severity": m.severity}


def _apply_mapping_override(db: Session, o: Obligation, body: ObligationPatch, before: dict) -> bool:
    """Let the officer correct the AI's control, coverage or severity. Returns True if anything changed.
    The confidence score is left alone; the override is flagged on the mapping and audited."""
    wants = {"control_id" in body.model_fields_set, body.coverage is not None, body.severity is not None}
    if wants == {False}:
        return False
    m = db.scalars(select(Mapping).where(Mapping.obligation_id == o.id)).first()
    if m is None:
        raise HTTPException(400, "This finding has not been analysed yet, so there is no mapping to change")
    control_id = body.control_id if "control_id" in body.model_fields_set else m.control_id
    coverage, severity = body.coverage or m.coverage, body.severity or m.severity
    control = None
    if control_id is not None:
        control = db.get(Control, control_id)
        if control is None:
            raise HTTPException(400, "Unknown control")
    if coverage in ("covered", "partial") and control is None:
        raise HTTPException(400, f"{coverage.title()} needs a matched control. Pick one, or set coverage to Gap")
    snap = _mapping_snapshot(m)
    new = {"control_id": control_id, "coverage": coverage, "severity": severity}
    if new == snap:
        return False
    before["mapping"] = snap
    m.control_id, m.coverage, m.severity = control_id, coverage, severity
    m.policy_id = control.policy_id if control else None
    m.overridden = True
    return True


@app.patch("/obligations/{obligation_id}")
def review_obligation(request: Request, obligation_id: int, body: ObligationPatch, db: Session = Depends(get_db),
                      role: str = Depends(get_role)):
    """The human gate (FR7, FR8): only the Compliance Officer decides, and every decision is audited."""
    if role != "officer":
        raise HTTPException(403, "Only the Compliance Officer can approve, edit or reject findings")
    o = require_obligation(db, request, obligation_id)
    if not o:
        raise HTTPException(404, "Obligation not found")
    before = _snapshot(o)
    mapping_changed = False
    if body.decision == "edit":
        changes = {}
        mapping_changed = _apply_mapping_override(db, o, body, before)
        for k in EDITABLE:
            v = getattr(body, k)
            if v is None:
                continue
            v = v.strip()
            if k == "deadline":
                v = v or None  # an empty deadline clears it
            elif not v:
                raise HTTPException(400, f"{k} cannot be empty")
            if v != before[k]:
                changes[k] = v
        if not changes and not mapping_changed:
            raise HTTPException(400, "Edit changed nothing")
        for k, v in changes.items():
            setattr(o, k, v)
        if "deadline" in changes:
            o.deadline, o.deadline_kind = classify_deadline(changes["deadline"])
        o.status = "edited"
    else:
        o.status = "approved" if body.decision == "approve" else "rejected"
    after = _snapshot(o)
    if mapping_changed:
        after["mapping"] = _mapping_snapshot(db.scalars(select(Mapping).where(Mapping.obligation_id == o.id)).first())
    if body.reason:
        after["reason"] = body.reason.strip()
    audit.write(db, role, "obligation", o.id, body.decision, before, after)
    return _enrich(db, [o])[0]


BULK_REASON = "Bulk approve: routine (Covered, quote verbatim, confidence at or above {floor:.2f})"


def _bulk_eligible(request: Request, db: Session, circular_id: int | None, floor: float) -> list[Obligation]:
    """Pending findings that are safe to approve in one go: Covered, quote verbatim in the PDF, not a demo
    tripwire, and confident. Decided on the server so the client can never widen the set."""
    q = (select(Obligation).join(Mapping, Mapping.obligation_id == Obligation.id)
         .where(Obligation.status == "pending", Obligation.is_synthetic.is_(False), Mapping.coverage == "covered",
                Obligation.quote_match >= 1.0, Obligation.confidence >= floor))
    ids = visible_circular_ids(request, db)
    if ids is not None:
        q = q.where(Obligation.circular_id.in_(ids))
    if circular_id:
        q = q.where(Obligation.circular_id == circular_id)
    return list(db.scalars(q.order_by(Obligation.id)))


@app.post("/obligations/bulk-review")
def bulk_approve(request: Request, body: BulkReview, db: Session = Depends(get_db), role: str = Depends(get_role)):
    """Approve routine findings in bulk (FR7). Preview first (confirm=false), then confirm with the count seen."""
    if role != "officer":
        raise HTTPException(403, "Only the Compliance Officer can approve findings")
    if body.circular_id:
        require_circular(db, request, body.circular_id)
    floor = max(config.BULK_APPROVE_MIN_CONFIDENCE, body.min_confidence or 0.0)
    eligible = _bulk_eligible(request, db, body.circular_id, floor)
    sample = [{"id": o.id, "clause_id": o.clause_id, "summary": o.summary, "confidence": o.confidence}
              for o in eligible[:5]]
    if not body.confirm:
        return {"eligible": len(eligible), "approved": 0, "threshold": floor, "sample": sample}
    if body.expected_count is None or body.expected_count != len(eligible):
        raise HTTPException(409, f"The routine set changed ({len(eligible)} now, {body.expected_count} previewed). Preview again.")
    for o in eligible:
        before = _snapshot(o)
        o.status = "approved"
        after = {**_snapshot(o), "reason": BULK_REASON.format(floor=floor), "bulk": True}
        audit.write(db, role, "obligation", o.id, "approve", before, after)
    return {"eligible": len(eligible), "approved": len(eligible), "threshold": floor, "sample": sample}


ACTION_STATES = ("open", "in_progress", "done", "needs_rereview")
_ISO_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def _action_dict(a: Action, o: Obligation, m: Mapping | None, circ: Circular | None) -> dict:
    overdue = bool(a.due_date and _ISO_DATE.match(a.due_date) and a.state != "done" and a.due_date < date.today().isoformat())
    return {"id": a.id, "obligation_id": o.id, "title": a.title, "owner": a.owner, "draft_update": a.draft_update,
            "due_date": a.due_date, "state": a.state, "notes": a.notes or "", "overdue": overdue,
            "clause_id": o.clause_id, "summary": o.summary, "status": o.status,
            "coverage": m.coverage if m else None, "severity": m.severity if m else None,
            "circular": {"id": circ.id, "title": circ.title, "regulator": circ.regulator} if circ else None}


def _visible_action(db: Session, request: Request, action_id: int) -> tuple[Action, Obligation]:
    a = db.get(Action, action_id)
    o = db.get(Obligation, a.obligation_id) if a else None
    ids = visible_circular_ids(request, db)
    if not a or not o or (ids is not None and o.circular_id not in ids):
        raise HTTPException(404, "Action not found")
    return a, o


@app.get("/actions")
def list_actions(request: Request, circular_id: int | None = None, owner: str | None = None,
                 state: str | None = None, db: Session = Depends(get_db)):
    """The remediation board: tasks from findings the officer has approved or edited (never unreviewed AI drafts)."""
    q = (select(Action, Obligation).join(Obligation, Obligation.id == Action.obligation_id)
         .where(Obligation.status.in_(["approved", "edited"]), Obligation.is_synthetic.is_(False)))
    ids = visible_circular_ids(request, db)
    if ids is not None:
        q = q.where(Obligation.circular_id.in_(ids))
    if circular_id:
        q = q.where(Obligation.circular_id == circular_id)
    if owner:
        q = q.where(Action.owner == owner)
    if state:
        if state not in ACTION_STATES:
            raise HTTPException(400, f"state must be one of {list(ACTION_STATES)}")
        q = q.where(Action.state == state)
    pairs = db.execute(q.order_by(Action.id)).all()
    maps = {m.obligation_id: m for m in db.scalars(select(Mapping).where(Mapping.obligation_id.in_([o.id for _, o in pairs])))}
    circs = {c.id: c for c in db.scalars(select(Circular))}
    rows = [_action_dict(a, o, maps.get(o.id), circs.get(o.circular_id)) for a, o in pairs]
    # Overdue first, then by due date (undated last), so the board opens on what needs attention.
    rows.sort(key=lambda r: (not r["overdue"], r["due_date"] is None, r["due_date"] or "", r["id"]))
    return rows


@app.patch("/actions/{action_id}")
def update_action(request: Request, action_id: int, body: ActionPatch, db: Session = Depends(get_db),
                  role: str = Depends(get_role)):
    """Progress a task and record implementation notes. Officers and control owners may; every change is audited."""
    if role not in ("officer", "control_owner"):
        raise HTTPException(403, "Only the Compliance Officer or a Control Owner can update actions")
    a, o = _visible_action(db, request, action_id)
    if o.status not in ("approved", "edited"):
        raise HTTPException(409, "This action's finding is not approved, so the task is not active")
    before = {"state": a.state, "notes": a.notes or ""}
    after = dict(before)
    if body.state is not None and body.state != a.state:
        if a.state == "needs_rereview" and role != "officer":
            raise HTTPException(403, "Only the Compliance Officer can clear a re-review flag")
        after["state"] = body.state
    if body.notes is not None:
        after["notes"] = body.notes.strip()
    if after == before:
        raise HTTPException(400, "Update changed nothing")
    a.state, a.notes = after["state"], after["notes"]
    audit.write(db, role, "action", a.id, "update_action", before, after)
    m = db.scalars(select(Mapping).where(Mapping.obligation_id == o.id)).first()
    return _action_dict(a, o, m, db.get(Circular, o.circular_id))


@app.get("/controls")
def list_controls(request: Request, db: Session = Depends(get_db)):
    """The caller's control register: lets the officer pick a different control when remapping a finding."""
    scope = _register_scope(request, db)
    pols = {p.id: p for p in registers.policies(db, scope)}
    return [{"id": c.id, "name": c.name, "owner": c.owner,
             "policy": pols[c.policy_id].section if c.policy_id in pols else None}
            for c in registers.controls(db, scope)]


# ---------------------------------------------------------------- Register: the user's own policies and controls

def _uid(request: Request) -> int | None:
    user = getattr(request.state, "user", None)
    return user.id if user else None


def _register_scope(request: Request, db: Session) -> int | None:
    """Whose register applies to this caller: their own if they have started one, else the shared sample."""
    return registers.scope_for(db, _uid(request))


def _register_writer(request: Request, db: Session, role: str) -> int | None:
    """The owner id to write under. Officer only, and always into the caller's own register, never the shared
    sample: the first entry a user adds is what starts their register. (Auth off: the shared register.)"""
    if role != "officer":
        raise HTTPException(403, "Only the Compliance Officer can change the register")
    return _uid(request)


def _register_audit(db: Session, request: Request, role: str, action: str, before: object, after: object) -> None:
    audit.write(db, role, "register", _uid(request) or 0, action, before, after)


def _own_policy(db: Session, owner: int | None, policy_id: int) -> Policy:
    p = db.get(Policy, policy_id)
    if p is None or p.owner_id != owner:
        raise HTTPException(404, "Policy not found in your register")
    return p


def _own_control(db: Session, owner: int | None, control_id: int) -> Control:
    c = db.get(Control, control_id)
    if c is None or c.owner_id != owner:
        raise HTTPException(404, "Control not found in your register")
    return c


def _policy_dict(p: Policy) -> dict:
    return {"id": p.id, "title": p.title, "section": p.section, "text": p.text}


def _control_dict(c: Control) -> dict:
    return {"id": c.id, "name": c.name, "description": c.description, "owner": c.owner, "system": c.system,
            "policy_id": c.policy_id}


@app.get("/register")
def get_register(request: Request, db: Session = Depends(get_db)):
    scope = _register_scope(request, db)
    pols, ctls = registers.policies(db, scope), registers.controls(db, scope)
    linked = Counter(c.policy_id for c in ctls if c.policy_id)
    return {"using": "own" if scope is not None else "sample",
            "policies": [{**_policy_dict(p), "control_count": linked.get(p.id, 0)} for p in pols],
            "controls": [_control_dict(c) for c in ctls]}


@app.post("/register/copy-sample")
def copy_sample_register(request: Request, db: Session = Depends(get_db), role: str = Depends(get_role)):
    """Give the caller an editable copy of the shared sample register as their own."""
    if role != "officer":
        raise HTTPException(403, "Only the Compliance Officer can change the register")
    uid = _uid(request)
    if uid is None:
        raise HTTPException(400, "Sign in to keep your own register")
    try:
        result = registers.copy_sample(db, uid)
    except ValueError as e:
        raise HTTPException(409, str(e))
    _register_audit(db, request, role, "copy_sample_register", None, result)
    return result


@app.post("/register/policies")
def add_policy(request: Request, body: PolicyIn, db: Session = Depends(get_db), role: str = Depends(get_role)):
    owner = _register_writer(request, db, role)
    title, section = body.title.strip(), body.section.strip()
    if any(p.title.lower() == title.lower() and p.section.lower() == section.lower() for p in registers.policies(db, owner)):
        raise HTTPException(409, "That policy section already exists")
    p = Policy(title=title, section=section, text=body.text.strip(), owner_id=owner)
    db.add(p)
    db.flush()
    _register_audit(db, request, role, "add_policy", None, _policy_dict(p))
    return _policy_dict(p)


@app.patch("/register/policies/{policy_id}")
def edit_policy(request: Request, policy_id: int, body: PolicyPatch, db: Session = Depends(get_db),
                role: str = Depends(get_role)):
    owner = _register_writer(request, db, role)
    p = _own_policy(db, owner, policy_id)
    before = _policy_dict(p)
    for k in ("title", "section", "text"):
        v = getattr(body, k)
        if v is not None:
            setattr(p, k, v.strip())
    if any(q.id != p.id and q.title.lower() == p.title.lower() and q.section.lower() == p.section.lower()
           for q in registers.policies(db, owner)):
        raise HTTPException(409, "That policy section already exists")
    after = _policy_dict(p)
    if after == before:
        raise HTTPException(400, "Edit changed nothing")
    _register_audit(db, request, role, "edit_policy", before, after)
    return after


@app.delete("/register/policies/{policy_id}")
def delete_policy(request: Request, policy_id: int, db: Session = Depends(get_db), role: str = Depends(get_role)):
    owner = _register_writer(request, db, role)
    p = _own_policy(db, owner, policy_id)
    use = registers.policy_usage(db, p.id)
    if use["controls"] or use["findings"]:
        raise HTTPException(409, f"This policy section is linked to {use['controls']} control(s) and {use['findings']} finding(s). "
                                 "Unlink the controls first; findings keep their history")
    before = _policy_dict(p)
    db.delete(p)
    _register_audit(db, request, role, "delete_policy", before, None)
    return {"deleted": policy_id}


def _check_control_policy(db: Session, owner: int | None, policy_id: int | None) -> None:
    if policy_id is not None:
        _own_policy(db, owner, policy_id)  # a control may only point at a policy in the same register


@app.post("/register/controls")
def add_control(request: Request, body: ControlIn, db: Session = Depends(get_db), role: str = Depends(get_role)):
    owner = _register_writer(request, db, role)
    _check_control_policy(db, owner, body.policy_id)
    name = body.name.strip()
    if any(c.name.lower() == name.lower() for c in registers.controls(db, owner)):
        raise HTTPException(409, "A control with that name already exists")
    c = Control(name=name, description=body.description.strip(), owner=body.owner.strip(), system=body.system.strip(),
                policy_id=body.policy_id, owner_id=owner)
    db.add(c)
    db.flush()
    _register_audit(db, request, role, "add_control", None, _control_dict(c))
    return _control_dict(c)


@app.patch("/register/controls/{control_id}")
def edit_control(request: Request, control_id: int, body: ControlPatch, db: Session = Depends(get_db),
                 role: str = Depends(get_role)):
    owner = _register_writer(request, db, role)
    c = _own_control(db, owner, control_id)
    before = _control_dict(c)
    if "policy_id" in body.model_fields_set:
        _check_control_policy(db, owner, body.policy_id)
        c.policy_id = body.policy_id
    for k in ("name", "description", "owner", "system"):
        v = getattr(body, k)
        if v is not None:
            setattr(c, k, v.strip())
    if any(o.id != c.id and o.name.lower() == c.name.lower() for o in registers.controls(db, owner)):
        raise HTTPException(409, "A control with that name already exists")
    after = _control_dict(c)
    if after == before:
        raise HTTPException(400, "Edit changed nothing")
    _register_audit(db, request, role, "edit_control", before, after)
    return after


@app.delete("/register/controls/{control_id}")
def delete_control(request: Request, control_id: int, db: Session = Depends(get_db), role: str = Depends(get_role)):
    owner = _register_writer(request, db, role)
    c = _own_control(db, owner, control_id)
    used = registers.control_usage(db, c.id)
    if used:
        raise HTTPException(409, f"This control is the match for {used} finding(s). Re-map them first, or keep the control")
    before = _control_dict(c)
    db.delete(c)
    _register_audit(db, request, role, "delete_control", before, None)
    return {"deleted": control_id}


@app.post("/register/import")
def import_register(request: Request, kind: str = Form(...), file: UploadFile = File(...),
                    db: Session = Depends(get_db), role: str = Depends(get_role)):
    """Add controls or policy sections from a file. Existing entries are never overwritten; duplicates are skipped."""
    if kind not in ("controls", "policies"):
        raise HTTPException(400, "kind must be controls or policies")
    owner = _register_writer(request, db, role)
    data = file.file.read(registers.MAX_IMPORT_BYTES + 1)
    if len(data) > registers.MAX_IMPORT_BYTES:
        raise HTTPException(413, "File is too large (2 MB limit)")
    name = file.filename or ""
    try:
        if kind == "controls":
            result = registers.import_controls(db, owner, registers.parse_controls(name, data))
        else:
            result = registers.import_policies(db, owner, registers.parse_policies(name, data))
    except registers.RegisterFileError as e:
        raise HTTPException(422, str(e))
    if result["added"]:
        _register_audit(db, request, role, f"import_{kind}", None, {"file": Path(name).name, **result})
    return result


def _highlight_rects(page: "pymupdf.Page", quote: str) -> list:
    """Find the quote on the page. Long quotes wrap across lines and footnote noise can break a
    full-text search, so fall back to searching 6-word chunks."""
    rects = page.search_for(quote)
    if rects:
        return rects
    words = quote.split()
    for i in range(0, len(words), 6):
        chunk = " ".join(words[i:i + 6])
        if len(chunk) >= 12:
            rects += page.search_for(chunk)
    return rects


@app.get("/obligations/{obligation_id}/page-image")
def page_image(request: Request, obligation_id: int, dpi: int = 110, db: Session = Depends(get_db)):
    """The source page as a PNG with the quoted clause highlighted (the proof the officer checks)."""
    o = require_obligation(db, request, obligation_id)
    circ = db.get(Circular, o.circular_id) if o else None
    if not o or not circ:
        raise HTTPException(404, "Source page not available")
    if circ.file_path.startswith(storage.SUPABASE_PREFIX):
        try:
            pdf_bytes = storage.download_pdf(circ.file_path)
        except RuntimeError as e:
            raise HTTPException(502, str(e))
        if not pdf_bytes:
            raise HTTPException(404, "Source page not available")
        doc_ctx = pymupdf.open(stream=pdf_bytes, filetype="pdf")
    else:
        if not Path(circ.file_path).is_file():
            raise HTTPException(404, "Source page not available")
        doc_ctx = pymupdf.open(circ.file_path)
    with doc_ctx as doc:
        if not 1 <= o.page <= len(doc):
            raise HTTPException(404, "Page out of range")
        page = doc[o.page - 1]
        rects = _highlight_rects(page, o.source_quote)
        for r in rects:
            page.draw_rect(r, color=None, fill=(1, 0.85, 0), fill_opacity=0.45)  # in memory only
        png = page.get_pixmap(dpi=min(max(dpi, 60), 200)).tobytes("png")
    return Response(png, media_type="image/png", headers={
        "X-Highlight-Count": str(len(rects)), "Cache-Control": "no-store",
        "Access-Control-Expose-Headers": "X-Highlight-Count"})


def _require_demo_officer(role: str) -> None:
    if not config.DEMO_TOOLS:
        raise HTTPException(404, "Demo tools are disabled (DEMO_TOOLS=0)")
    if role != "officer":
        raise HTTPException(403, "Only the Compliance Officer can run the tripwire")


@app.post("/debug/tripwire")
def run_tripwire(request: Request, circular_id: int | None = None, db: Session = Depends(get_db), role: str = Depends(get_role)):
    """Inject a fabricated clause and let the real verifier catch it (stand-out feature S1)."""
    _require_demo_officer(role)
    if circular_id:
        circ = require_circular(db, request, circular_id)
    else:
        ids = visible_circular_ids(request, db)
        circ = db.scalars(select(Circular).where(*([Circular.id.in_(ids)] if ids is not None else [])).order_by(Circular.id)).first()
    if not circ or not circ.pages:
        raise HTTPException(404, "Load a circular first")
    return tripwire.inject(db, circ, role)


@app.delete("/debug/tripwire")
def clear_tripwire(db: Session = Depends(get_db), role: str = Depends(get_role)):
    _require_demo_officer(role)
    return {"removed": tripwire.remove_all(db, role)}


@app.get("/diff")
def amendment_diff(request: Request, old_id: int, new_id: int, notes: bool = True, db: Session = Depends(get_db)):
    """What changed between two versions of a circular (S2). Read-only; notes need the LLM but the diff does not."""
    require_circular(db, request, old_id)
    require_circular(db, request, new_id)
    try:
        return diffmod.compute(db, old_id, new_id, notes=notes)
    except ValueError as e:
        raise HTTPException(400, str(e))


@app.post("/diff/apply")
def apply_amendment(request: Request, body: DiffApply, db: Session = Depends(get_db), role: str = Depends(get_role)):
    """Flag approved actions the amendment invalidates and optionally carry decisions on unchanged clauses forward."""
    if role != "officer":
        raise HTTPException(403, "Only the Compliance Officer can apply an amendment")
    require_circular(db, request, body.old_id)
    require_circular(db, request, body.new_id)
    try:
        result = diffmod.apply_impact(db, body.old_id, body.new_id, role, body.carry_forward)
    except ValueError as e:
        raise HTTPException(400, str(e))
    audit.write(db, role, "circular", body.new_id, "apply_amendment", {"old_id": body.old_id}, result)
    return result


@app.post("/circulars/{circular_id}/analyze")
def analyze_circular(request: Request, circular_id: int, limit: int | None = None, reanalyze: bool = False,
                     db: Session = Depends(get_db), role: str = Depends(get_role)):
    """Map to controls, analyse gaps, draft actions. `limit` caps obligations per call (quota-friendly).
    reanalyze=true first clears the mappings and open tasks of findings still pending (never decided findings or
    officer overrides), so a changed register is applied to them."""
    require_circular(db, request, circular_id)
    cleared = registers.clear_pending_analysis(db, circular_id) if reanalyze else None
    try:
        mapped = map_and_gap(db, circular_id, limit=limit)
        drafted = draft_actions(db, circular_id, limit=limit)
    except CacheMiss as e:
        raise HTTPException(503, f"Offline and not cached: {e}")
    except (LLMError, ValueError) as e:
        raise HTTPException(502, f"Analysis failed: {e}")
    audit.write(db, role, "circular", circular_id, "reanalyze" if reanalyze else "analyze", None,
                {"mapping": mapped, "actions": drafted, **({"cleared": cleared} if cleared else {})})
    return {"circular_id": circular_id, "mapping": mapped, "actions": drafted}


@app.get("/dashboard")
def dashboard(request: Request, circular_id: int | None = None, db: Session = Depends(get_db)):
    """Aggregates for the Head of Compliance (FR9). "Open" means not rejected."""
    q = select(Obligation)
    ids = visible_circular_ids(request, db)
    if ids is not None:
        q = q.where(Obligation.circular_id.in_(ids))
    if circular_id:
        q = q.where(Obligation.circular_id == circular_id)
    obs = db.scalars(q).all()
    ids = [o.id for o in obs]
    maps = {m.obligation_id: m for m in db.scalars(select(Mapping).where(Mapping.obligation_id.in_(ids)))}
    acts = {a.obligation_id: a for a in db.scalars(select(Action).where(Action.obligation_id.in_(ids)))}
    circs = {c.id: c for c in db.scalars(select(Circular))}

    by_status = Counter(o.status for o in obs)
    severity, coverage, bands = Counter(), Counter(), Counter()
    sev_by_cov = {c: Counter() for c in ("gap", "partial", "covered")}
    per_circ: dict[int, Counter] = {}
    deadlines, top, relative = [], [], 0
    unmapped = 0
    for o in obs:
        if o.status == "rejected":
            continue
        m = maps.get(o.id)
        pc = per_circ.setdefault(o.circular_id, Counter())
        pc["open"] += 1
        pc["pending"] += o.status == "pending"
        if not m:
            unmapped += 1
            continue
        severity[m.severity] += 1
        coverage[m.coverage] += 1
        sev_by_cov[m.coverage][m.severity] += 1
        pc["gaps"] += m.coverage == "gap"
        pc["high"] += m.severity == "high"
        pr = priority(m.severity, m.coverage, o.deadline, o.deadline_kind)
        bands[pr["band"]] += 1
        item = {"id": o.id, "clause_id": o.clause_id, "summary": o.summary, "severity": m.severity,
                "coverage": m.coverage, "status": o.status, "priority": pr["score"], "band": pr["band"],
                "regulator": circs[o.circular_id].regulator if o.circular_id in circs else ""}
        if o.deadline_kind == "absolute":
            deadlines.append({**item, "deadline": o.deadline, "days": pr["days_to_deadline"]})
        elif o.deadline_kind == "relative":
            relative += 1
        if o.status == "pending":
            top.append(item)

    open_obs = [o for o in obs if o.status != "rejected"]
    open_actions = sum(1 for o in open_obs if o.id in acts and acts[o.id].state in ("open", "in_progress"))
    return {
        "totals": {"obligations": len(obs), "open": len(open_obs), "pending_review": by_status["pending"],
                   "low_confidence_pending": sum(1 for o in obs if o.status == "pending" and needs_careful_review(o.confidence)),
                   "open_actions": open_actions, "unmapped": unmapped,
                   "actions_needing_rereview": sum(1 for o in open_obs if o.id in acts and acts[o.id].state == "needs_rereview")},
        "by_status": {s: by_status[s] for s in ("pending", "approved", "edited", "rejected")},
        "by_severity": {s: severity[s] for s in ("high", "medium", "low")},
        "by_coverage": {c: coverage[c] for c in ("gap", "partial", "covered")},
        "severity_by_coverage": [{"coverage": c, **{s: sev_by_cov[c][s] for s in ("high", "medium", "low")}}
                                 for c in ("gap", "partial", "covered")],
        "priority_bands": {b: bands[b] for b in ("critical", "high", "medium", "low")},
        "by_circular": [{"id": cid, "title": circs[cid].title, "regulator": circs[cid].regulator,
                         "open": c["open"], "pending": c["pending"], "gaps": c["gaps"], "high": c["high"]}
                        for cid, c in sorted(per_circ.items()) if cid in circs],
        "deadlines": sorted(deadlines, key=lambda d: d["deadline"] or "")[:15],
        "relative_deadline_count": relative,
        "top_priority": sorted(top, key=lambda t: -t["priority"])[:8],
    }


def _csv_safe(v: object) -> str:
    """Neutralise spreadsheet formula injection: a cell that starts with = + - @ is read as a formula."""
    s = "" if v is None else str(v)
    return "'" + s if s[:1] in ("=", "+", "-", "@", "\t", "\r") else s


@app.get("/export")
def export_action_plan(request: Request, circular_id: int | None = None, db: Session = Depends(get_db)):
    """CSV of the officer-approved (or edited) findings with their mapping and drafted task (FR11)."""
    q = select(Obligation).where(Obligation.status.in_(["approved", "edited"]), Obligation.is_synthetic.is_(False))
    ids = visible_circular_ids(request, db)
    if ids is not None:
        q = q.where(Obligation.circular_id.in_(ids))
    if circular_id:
        q = q.where(Obligation.circular_id == circular_id)
    obs = db.scalars(q.order_by(Obligation.circular_id, Obligation.id)).all()
    rows = _enrich(db, obs)
    out = io.StringIO()
    w = csv.writer(out)
    w.writerow(["obligation_id", "regulator", "circular", "clause_id", "page", "status", "summary", "action",
                "responsible_function", "deadline", "confidence", "coverage", "severity", "priority_band",
                "matched_control", "task_title", "task_owner", "task_due", "draft_update", "source_quote"])
    for r in rows:
        m, a, c = r["mapping"] or {}, r["drafted_action"] or {}, r["circular"] or {}
        w.writerow([_csv_safe(v) for v in (
            r["id"], c.get("regulator"), c.get("title"), r["clause_id"], r["page"], r["status"], r["summary"],
            r["action"], r["responsible_function"], r["deadline"], r["confidence"], m.get("coverage"),
            m.get("severity"), (r["priority"] or {}).get("band"), (m.get("control") or {}).get("name"),
            a.get("title"), a.get("owner"), a.get("due_date"), a.get("draft_update"), r["source_quote"])])
    return Response(out.getvalue(), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": 'attachment; filename="reglens_action_plan.csv"'})


@app.get("/audit")
def list_audit(request: Request, db: Session = Depends(get_db), limit: int = 200, entity: str | None = None,
               entity_id: int | None = None, actor: str | None = None):
    q = select(AuditLog)
    ids = visible_circular_ids(request, db)
    if ids is not None:  # only the history of the user's own circulars, their obligations and actions
        ob_ids = select(Obligation.id).where(Obligation.circular_id.in_(ids))
        act_ids = select(Action.id).where(Action.obligation_id.in_(ob_ids))
        q = q.where(or_((AuditLog.entity == "register") & (AuditLog.entity_id == _uid(request)),
                        (AuditLog.entity == "circular") & AuditLog.entity_id.in_(ids),
                        (AuditLog.entity == "obligation") & AuditLog.entity_id.in_(ob_ids),
                        (AuditLog.entity == "action") & AuditLog.entity_id.in_(act_ids)))
    if entity:
        q = q.where(AuditLog.entity == entity)
    if entity_id is not None:
        q = q.where(AuditLog.entity_id == entity_id)
    if actor:
        q = q.where(AuditLog.actor == actor)
    rows = db.scalars(q.order_by(AuditLog.id.desc()).limit(limit)).all()
    return [{"id": r.id, "timestamp": r.timestamp, "actor": r.actor, "entity": r.entity,
             "entity_id": r.entity_id, "action": r.action, "before": r.before_json,
             "after": r.after_json, "hash": r.hash} for r in rows]


@app.get("/audit/verify")
def verify_audit(db: Session = Depends(get_db)):
    ok, bad = audit.verify_chain(db)
    return {"ok": ok, "first_bad_row": bad}
