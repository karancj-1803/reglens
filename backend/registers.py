"""Per-user policy and control registers (gap 1).

A register is the set of Policy and Control rows with the same owner_id. Rows with owner_id NULL are the shared
sample register that ships with the demo. Whose register applies is decided in one place, scope_for: a user's own
register if they have started one, otherwise the shared sample. Analysis uses the circular owner's register; the
policy chatbot and the Register screen use the signed-in user's.
"""
import csv
import io
import re
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from models import Action, Control, Mapping, Obligation, Policy

MAX_IMPORT_BYTES = 2 * 1024 * 1024
MAX_IMPORT_ROWS = 2000
PART_CHARS = 1500  # a headingless policy is cut into parts of about this size so retrieval stays precise


class RegisterFileError(ValueError):
    """The uploaded file cannot be read as a register."""


def _owned(col, scope: int | None):
    return col.is_(None) if scope is None else col == scope


def scope_for(db: Session, owner_id: int | None) -> int | None:
    """The owner's own register if they have any policy or control, else None (the shared sample)."""
    if owner_id is None:
        return None
    mine = db.scalar(select(Control.id).where(Control.owner_id == owner_id).limit(1)) or \
        db.scalar(select(Policy.id).where(Policy.owner_id == owner_id).limit(1))
    return owner_id if mine else None


def controls(db: Session, scope: int | None) -> list[Control]:
    return list(db.scalars(select(Control).where(_owned(Control.owner_id, scope)).order_by(Control.id)))


def policies(db: Session, scope: int | None) -> list[Policy]:
    return list(db.scalars(select(Policy).where(_owned(Policy.owner_id, scope)).order_by(Policy.id)))


def copy_sample(db: Session, user_id: int) -> dict:
    """Give a user an editable copy of the shared sample register as their own. A user's register also starts
    implicitly with the first policy or control they add, so there is no separate empty start."""
    if scope_for(db, user_id) == user_id:
        raise ValueError("You already have your own register")
    remap: dict[int, Policy] = {}
    for p in policies(db, None):
        clone = Policy(title=p.title, section=p.section, text=p.text, owner_id=user_id)
        db.add(clone)
        remap[p.id] = clone
    db.flush()
    n_ctl = 0
    for c in controls(db, None):
        db.add(Control(name=c.name, description=c.description, owner=c.owner, system=c.system,
                       policy_id=remap[c.policy_id].id if c.policy_id in remap else None, owner_id=user_id))
        n_ctl += 1
    db.flush()
    return {"policies": len(remap), "controls": n_ctl}


def policy_usage(db: Session, policy_id: int) -> dict:
    return {"controls": len(list(db.scalars(select(Control.id).where(Control.policy_id == policy_id)))),
            "findings": len(list(db.scalars(select(Mapping.id).where(Mapping.policy_id == policy_id))))}


def control_usage(db: Session, control_id: int) -> int:
    return len(list(db.scalars(select(Mapping.id).where(Mapping.control_id == control_id))))


def clear_pending_analysis(db: Session, circular_id: int) -> dict:
    """Prepare a re-analysis against a changed register. Only findings still pending are touched; anything the
    officer has decided, and any mapping the officer overrode, is left exactly as it is."""
    pending = select(Obligation.id).where(Obligation.circular_id == circular_id, Obligation.status == "pending")
    maps = list(db.scalars(select(Mapping).where(Mapping.obligation_id.in_(pending), Mapping.overridden.is_(False))))
    acts = list(db.scalars(select(Action).where(Action.obligation_id.in_(pending), Action.state == "open")))
    for row in [*maps, *acts]:
        db.delete(row)
    db.flush()
    return {"mappings_cleared": len(maps), "actions_cleared": len(acts)}


# ---------------------------------------------------------------- import

def _rows_from_table(name: str, data: bytes) -> list[dict]:
    """CSV or XLSX to a list of dicts with lower-cased, underscore-joined column names."""
    suffix = Path(name).suffix.lower()
    if suffix == ".csv":
        text = data.decode("utf-8-sig", errors="replace")
        raw = list(csv.DictReader(io.StringIO(text)))
    elif suffix in (".xlsx", ".xlsm"):
        import pandas as pd
        try:
            raw = pd.read_excel(io.BytesIO(data), dtype=str).fillna("").to_dict("records")
        except Exception as e:  # corrupt or password-protected workbook
            raise RegisterFileError(f"Could not read the spreadsheet: {e}") from e
    else:
        raise RegisterFileError("Use a .csv or .xlsx file")
    if len(raw) > MAX_IMPORT_ROWS:
        raise RegisterFileError(f"Too many rows ({len(raw)}). The limit is {MAX_IMPORT_ROWS}")
    return [{re.sub(r"\s+", "_", str(k).strip().lower()): (v or "").strip() if isinstance(v, str) else str(v or "").strip()
             for k, v in r.items() if k} for r in raw]


def parse_controls(name: str, data: bytes) -> list[dict]:
    rows = _rows_from_table(name, data)
    need = {"name", "description", "owner"}
    if rows and not need <= set(rows[0]):
        raise RegisterFileError(f"Missing column(s): {', '.join(sorted(need - set(rows[0])))}. Expected name, description, owner, "
                           "and optionally system and policy_section")
    return rows


def parse_policies(name: str, data: bytes) -> list[dict]:
    """Policy sections from a table (title, section, text) or from Markdown / plain text.
    In text, '# Title' sets the policy and '## Section' starts a section; without headings the file is cut into parts."""
    suffix = Path(name).suffix.lower()
    if suffix in (".csv", ".xlsx", ".xlsm"):
        rows = _rows_from_table(name, data)
        need = {"title", "section", "text"}
        if rows and not need <= set(rows[0]):
            raise RegisterFileError(f"Missing column(s): {', '.join(sorted(need - set(rows[0])))}. Expected title, section, text")
        return rows
    if suffix not in (".md", ".txt"):
        raise RegisterFileError("Use a .md, .txt, .csv or .xlsx file")
    text = data.decode("utf-8-sig", errors="replace")
    title, section, buf, out = Path(name).stem.replace("_", " ").strip() or "Policy", "", [], []
    has_headings = bool(re.search(r"^#{1,3}\s+\S", text, re.M))

    def flush():
        body = "\n".join(buf).strip()
        if body:
            out.append({"title": title, "section": section or "General", "text": body})
        buf.clear()

    for line in text.splitlines():
        m = re.match(r"^(#{1,3})\s+(.*\S)\s*$", line)
        if m and len(m.group(1)) == 1:
            flush()
            title, section = m.group(2), ""
        elif m:
            flush()
            section = m.group(2)
        else:
            buf.append(line)
    flush()
    if has_headings:
        return out
    # No headings: one policy named after the file, in parts at paragraph boundaries.
    parts, cur = [], ""
    for para in re.split(r"\n\s*\n", text.strip()):
        if cur and len(cur) + len(para) > PART_CHARS:
            parts.append(cur)
            cur = ""
        cur = f"{cur}\n\n{para}".strip()
    if cur:
        parts.append(cur)
    return [{"title": title, "section": f"Part {i}", "text": p} for i, p in enumerate(parts, 1)]


def import_controls(db: Session, owner_id: int | None, rows: list[dict]) -> dict:
    by_section = {p.section.strip().lower(): p for p in policies(db, owner_id)}
    seen = {c.name.strip().lower() for c in controls(db, owner_id)}
    added = skipped = unmatched = 0
    warnings: list[str] = []
    for i, r in enumerate(rows, 2):  # row 1 is the header
        name, desc, dept = r.get("name", ""), r.get("description", ""), r.get("owner", "")
        if not (name and desc and dept):
            warnings.append(f"Row {i}: name, description and owner are all required")
            skipped += 1
            continue
        if name.lower() in seen:
            skipped += 1
            continue
        pol = by_section.get(r.get("policy_section", "").strip().lower()) if r.get("policy_section") else None
        if r.get("policy_section") and pol is None:
            unmatched += 1
        db.add(Control(name=name[:200], description=desc, owner=dept[:100], system=r.get("system", "")[:100],
                       policy_id=pol.id if pol else None, owner_id=owner_id))
        seen.add(name.lower())
        added += 1
    db.flush()
    if unmatched:
        warnings.append(f"{unmatched} control(s) named a policy section that is not in your register, so they have no policy link")
    return {"added": added, "skipped": skipped, "warnings": warnings[:10]}


def import_policies(db: Session, owner_id: int | None, rows: list[dict]) -> dict:
    seen = {(p.title.strip().lower(), p.section.strip().lower()) for p in policies(db, owner_id)}
    added = skipped = 0
    warnings: list[str] = []
    for i, r in enumerate(rows, 2):
        title, section, text = r.get("title", ""), r.get("section", ""), r.get("text", "")
        if not (title and section and text):
            warnings.append(f"Row {i}: title, section and text are all required")
            skipped += 1
            continue
        key = (title.lower(), section.lower())
        if key in seen:
            skipped += 1
            continue
        db.add(Policy(title=title[:200], section=section[:100], text=text, owner_id=owner_id))
        seen.add(key)
        added += 1
    db.flush()
    return {"added": added, "skipped": skipped, "warnings": warnings[:10]}
