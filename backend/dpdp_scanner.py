"""DPDP personal-data discovery (FR13): flag columns in a sample database that hold personal data.

Each column is scored from two independent signals: its NAME (token patterns such as aadhaar, mobile,
dob) and its SAMPLED VALUES (format checks: Verhoeff for Aadhaar, Luhn for cards, PAN and IFSC shapes,
phone, email). Findings report match rates and reasons only; no sampled value is ever returned or logged.

The scanner only ever reads data/dpdp_sample.sql into a throwaway in-memory SQLite database. It does not
accept caller-supplied SQL, so it cannot be steered at another database or at the filesystem.
"""
import re
import sqlite3
from dataclasses import dataclass
from datetime import date
from pathlib import Path
from typing import Callable

import config

SAMPLE_ROWS = 200       # rows sampled per column
MIN_CONFIDENCE = 0.5    # below this a column is treated as having no personal-data signal
MIN_VALUE_RATE = 0.6    # share of sampled values that must match a format to count as evidence

# ---------------------------------------------------------------- value checks

_D = [[0,1,2,3,4,5,6,7,8,9],[1,2,3,4,0,6,7,8,9,5],[2,3,4,0,1,7,8,9,5,6],[3,4,0,1,2,8,9,5,6,7],[4,0,1,2,3,9,5,6,7,8],
      [5,9,8,7,6,0,4,3,2,1],[6,5,9,8,7,1,0,4,3,2],[7,6,5,9,8,2,1,0,4,3],[8,7,6,5,9,3,2,1,0,4],[9,8,7,6,5,4,3,2,1,0]]
_P = [[0,1,2,3,4,5,6,7,8,9],[1,5,7,6,2,8,3,0,9,4],[5,8,0,3,7,9,6,1,4,2],[8,9,1,6,0,4,3,5,2,7],[9,4,5,3,1,2,6,8,7,0],
      [4,2,8,6,5,7,3,9,0,1],[2,7,9,3,8,0,6,4,1,5],[7,0,4,6,9,1,3,2,5,8]]


def verhoeff_ok(digits: str) -> bool:
    c = 0
    for i, ch in enumerate(reversed(digits)):
        c = _D[c][_P[i % 8][int(ch)]]
    return c == 0


def luhn_ok(digits: str) -> bool:
    total = 0
    for i, ch in enumerate(reversed(digits)):
        d = int(ch)
        if i % 2 == 1:
            d = d * 2 - 9 if d * 2 > 9 else d * 2
        total += d
    return total % 10 == 0


def _digits(v: str) -> str:
    return re.sub(r"[\s-]", "", v)


def is_aadhaar(v: str) -> bool:
    d = _digits(v)
    return bool(re.fullmatch(r"[2-9]\d{11}", d)) and verhoeff_ok(d)


def is_pan(v: str) -> bool:
    return bool(re.fullmatch(r"[A-Z]{5}\d{4}[A-Z]", v.strip().upper()))


_PHONE = r"(?:\+91[\s-]?|0)?[6-9]\d{9}"
_EMAIL = r"[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}"


def is_phone(v: str) -> bool:
    return bool(re.fullmatch(_PHONE, re.sub(r"[\s-]", "", v)))


def is_email(v: str) -> bool:
    return bool(re.fullmatch(_EMAIL, v.strip()))


def is_account_no(v: str) -> bool:
    return bool(re.fullmatch(r"\d{9,18}", v.strip()))


def is_ifsc(v: str) -> bool:
    return bool(re.fullmatch(r"[A-Z]{4}0[A-Z0-9]{6}", v.strip().upper()))


def is_card(v: str) -> bool:
    d = _digits(v)
    return bool(re.fullmatch(r"\d{13,19}", d)) and luhn_ok(d)


def is_upi(v: str) -> bool:
    return bool(re.fullmatch(r"[\w.\-]{2,64}@[A-Za-z]{2,32}", v.strip()))


def is_past_date(v: str) -> bool:
    m = re.fullmatch(r"(\d{4})-(\d{2})-(\d{2})(?:[ T].*)?", v.strip())
    if not m:
        return False
    try:
        return date(1900, 1, 1) <= date(int(m[1]), int(m[2]), int(m[3])) <= date.today()
    except ValueError:
        return False


def is_blood_group(v: str) -> bool:
    return bool(re.fullmatch(r"(?:A|B|AB|O)[+-]", v.strip().upper()))


def is_pincode(v: str) -> bool:
    return bool(re.fullmatch(r"[1-9]\d{5}", v.strip()))


# ---------------------------------------------------------------- rules


@dataclass(frozen=True)
class Rule:
    category: str                       # dpdp_category shown to the user
    group: str                          # Identifier | Contact | Financial | Special | Demographic
    risk: str                           # high | medium | low
    name: re.Pattern                    # matched against the snake_case column name
    action: str                         # recommended_action
    check: Callable[[str], bool] | None = None
    value_only: bool = False            # a strong format check may flag a column whose name says nothing
    blob_hint: bool = False             # a BLOB column strengthens the name signal


def _n(*alts: str) -> re.Pattern:
    return re.compile(r"(?:^|_)(?:" + "|".join(alts) + r")(?:_|$)")


RULES = [
    Rule("Aadhaar", "Identifier", "high", _n("aadhaar", "aadhar", "uidai", "uid"),
         "Mask to the last 4 digits and tokenise the full number. Do not store it unless a law requires it; confirm consent and a retention period.",
         is_aadhaar, value_only=True),
    Rule("PAN", "Identifier", "high", _n("pan", "pan_no", "pan_number", "permanent_account_number"),
         "Tokenise or mask all but the last 4 characters. Confirm the lawful purpose, consent and retention period.",
         is_pan, value_only=True),
    Rule("Government ID", "Identifier", "high", _n("passport", "voter_id", "voter", "driving_licen[cs]e", "dl_no", "ration_card"),
         "Tokenise and restrict access. Confirm the lawful purpose, consent and retention period."),
    Rule("Phone", "Contact", "medium", _n("phone", "mobile", "msisdn", "contact_no", "contact_number", "telephone", "tel", "cell"),
         "Mask in non-production and in UI lists. Check that consent covers the purpose and that retention is defined.",
         is_phone, value_only=True),
    Rule("Email", "Contact", "medium", _n("email", "e_mail", "mail", "email_id"),
         "Mask in non-production data. Check that consent covers the purpose and that retention is defined.",
         is_email, value_only=True),
    Rule("Address", "Contact", "medium", _n("address", "address_line", "street", "city", "pincode", "pin_code", "postal_code", "zip"),
         "Check consent and necessity; truncate to city level where full precision is not needed.",
         is_pincode),
    Rule("Date of birth", "Demographic", "medium", _n("dob", "birth", "birth_date", "birthdate", "date_of_birth", "age"),
         "Generalise to age band or year where possible. Confirm consent; apply the children's-data rules if minors are present.",
         is_past_date),
    Rule("Name", "Identifier", "medium", _n("name", "full_name", "first_name", "last_name", "surname", "customer_name", "person_name"),
         "Pseudonymise in analytics and test data. Confirm consent and a retention period."),
    Rule("Demographic", "Demographic", "medium", _n("gender", "sex", "religion", "caste", "marital_status", "nationality"),
         "Collect only if necessary for the stated purpose; check consent and restrict access."),
    Rule("Bank account", "Financial", "high", _n("account_no", "account_number", "bank_account_no", "bank_account", "acct_no", "iban"),
         "Tokenise and mask to the last 4 digits. Restrict access and apply the retention schedule.",
         is_account_no),
    Rule("IFSC", "Financial", "low", _n("ifsc", "ifsc_code"),
         "Low risk alone, but it identifies the branch when stored with an account number. Review it with the account column.",
         is_ifsc),
    Rule("Payment card", "Financial", "high", _n("card_number", "card_no", "credit_card", "debit_card", "cc_number"),
         "Tokenise (PCI DSS) and never store the full number or CVV in application tables.",
         is_card, value_only=True),
    Rule("UPI ID", "Financial", "medium", _n("upi", "upi_id", "vpa"),
         "Mask and limit to payment flows. Check consent and retention.", is_upi),
    Rule("Financial", "Financial", "medium", _n("salary", "income", "ctc", "net_worth", "credit_score", "cibil"),
         "Restrict to payroll or underwriting roles and check the retention period."),
    Rule("Health", "Special", "high", _n("diagnosis", "disease", "medical", "medication", "health", "blood_group", "blood_type",
                                         "allergy", "disability", "prescription", "treatment", "illness"),
         "Treat as highly sensitive: encrypt at rest, restrict access, confirm explicit consent and a short retention period.",
         is_blood_group),
    Rule("Biometric", "Special", "high", _n("fingerprint", "biometric", "face_embedding", "face_template", "iris", "retina", "voiceprint", "palm"),
         "Store only irreversible templates, encrypt at rest, restrict access and set a strict retention limit; confirm explicit consent.",
         blob_hint=True),
]

# "department_name" or "product_name" is a label, not a person.
_NOT_A_PERSON = {"department", "product", "branch", "policy", "company", "vendor", "file", "table", "role", "event",
                 "system", "source", "device", "project", "team", "region", "category", "bank", "city"}
_PERSON_TABLE = re.compile(r"customer|employee|patient|user|member|applicant|claim|person|enrol")
_FREE_TEXT = _n("notes", "note", "comments", "comment", "remarks", "description", "message")
_EMBEDDED = [("Phone", "phone number", re.compile(r"(?<!\d)" + _PHONE + r"(?!\d)")),
             ("Email", "email address", re.compile(_EMAIL)),
             ("PAN", "PAN", re.compile(r"\b[A-Z]{5}\d{4}[A-Z]\b"))]
_ACTION_EMBEDDED = ("Free-text field leaks personal data: redact it at capture, add input guidance, and clean up existing rows.")
_ACTION_NONE = "Ignore: no personal-data signal in the name or the sampled values."

# ---------------------------------------------------------------- scanning


def normalise(name: str) -> str:
    s = re.sub(r"([a-z0-9])([A-Z])", r"\1_\2", name)
    return re.sub(r"[^a-z0-9]+", "_", s.lower()).strip("_")


def _name_hit(rule: Rule, col: str) -> bool:
    if not rule.name.search(col):
        return False
    if rule.category == "Name":
        tokens = col.split("_")
        return not (len(tokens) > 1 and tokens[0] in _NOT_A_PERSON) and "file" not in tokens
    return True


def _sample_sql_path() -> Path:
    for candidate in (
        config.DATA_DIR / "dpdp_sample.sql",
        Path(__file__).resolve().parent / "dpdp_sample.sql",
    ):
        if candidate.is_file():
            return candidate
    raise FileNotFoundError(
        f"dpdp_sample.sql not found in {config.DATA_DIR} or {Path(__file__).resolve().parent}"
    )


def load_sample() -> sqlite3.Connection:
    con = sqlite3.connect(":memory:")
    con.executescript(_sample_sql_path().read_text(encoding="utf-8"))
    return con


def _tables(con: sqlite3.Connection) -> list[str]:
    return [r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")]


def _columns(con: sqlite3.Connection, table: str) -> list[tuple[str, str]]:
    return [(r[1], (r[2] or "").upper()) for r in con.execute(f'PRAGMA table_info("{table}")')]


def sample_overview() -> dict:
    con = load_sample()
    try:
        return {"source": "dpdp_sample.sql", "tables": [
            {"name": t, "columns": len(_columns(con, t)), "rows": con.execute(f'SELECT COUNT(*) FROM "{t}"').fetchone()[0]}
            for t in _tables(con)]}
    finally:
        con.close()


def _pct(x: float) -> str:
    return f"{round(x * 100)}%"


def _score_column(table: str, col: str, dtype: str, values: list[str]) -> dict | None:
    """Best personal-data match for one column, or None."""
    norm = normalise(col)
    is_blob = "BLOB" in dtype
    best: tuple[float, Rule, list[str]] | None = None
    for rule in RULES:
        named = _name_hit(rule, norm)
        rate = (sum(rule.check(v) for v in values) / len(values)) if (rule.check and values and not is_blob) else 0.0
        strong = rate >= MIN_VALUE_RATE
        if not named and not (rule.value_only and strong):
            continue
        name_w = 0.6 if named else 0.0
        if named and rule.category == "Name" and _PERSON_TABLE.search(table):
            name_w = 0.7
        if named and rule.blob_hint and is_blob:
            name_w = 0.8
        value_w = 0.9 * rate if strong else 0.0
        conf = 1 - (1 - name_w) * (1 - value_w)
        reasons = []
        if named:
            reasons.append(f"column name '{col}' matches {rule.category}")
        if strong:
            how = {"Aadhaar": "12 digits with a valid Verhoeff checksum", "Payment card": "13-19 digits passing the Luhn check"}.get(rule.category, "the expected format")
            reasons.append(f"{_pct(rate)} of {len(values)} sampled values are {how}")
        elif named and rule.value_only and values and not is_blob:  # a format-defined type whose values do not fit
            conf = min(conf, 0.5)
            reasons.append(f"only {_pct(rate)} of sampled values match the expected format (masked or irregular?)")
        if named and rule.blob_hint and is_blob:
            reasons.append("stored as a binary (BLOB) column")
        if named and rule.category == "Name" and _PERSON_TABLE.search(table):
            reasons.append(f"table '{table}' holds personal records")
        if best is None or conf > best[0]:
            best = (conf, rule, reasons)
    if best is None or best[0] < MIN_CONFIDENCE:
        return _scan_free_text(norm, dtype, values)
    conf, rule, reasons = best
    return {"category": rule.category, "group": rule.group, "risk": rule.risk, "confidence": round(conf, 2),
            "match_reason": "; ".join(reasons), "recommended_action": rule.action}


def _scan_free_text(norm: str, dtype: str, values: list[str]) -> dict | None:
    """Notes and comment columns can hold phone numbers or emails typed in by staff."""
    if not values or "BLOB" in dtype or not (_FREE_TEXT.search(norm) or "TEXT" in dtype):
        return None
    for category, label, pat in _EMBEDDED:
        hits = sum(bool(pat.search(v)) for v in values)
        if hits and (hits / len(values) >= 0.1 or hits >= 2):
            return {"category": f"{category} (in free text)", "group": "Contact", "risk": "medium",
                    "confidence": round(min(0.85, 0.5 + 0.3 * hits / len(values) + 0.1), 2),
                    "match_reason": f"{hits} of {len(values)} sampled free-text values embed a {label}",
                    "recommended_action": _ACTION_EMBEDDED}
    return None


def scan(tables: list[str] | None = None) -> dict:
    """Scan the sample database. Returns {source, summary, findings, ignored}."""
    con = load_sample()
    try:
        available = _tables(con)
        wanted = tables or available
        unknown = sorted(set(wanted) - set(available))
        if unknown:
            raise ValueError(f"Unknown table(s): {', '.join(unknown)}")
        findings, ignored, columns, rows_sampled = [], [], 0, 0
        for t in available:
            if t not in wanted:
                continue
            rows_sampled += con.execute(f'SELECT COUNT(*) FROM (SELECT 1 FROM "{t}" LIMIT {SAMPLE_ROWS})').fetchone()[0]
            for col, dtype in _columns(con, t):
                columns += 1
                raw = [r[0] for r in con.execute(f'SELECT "{col}" FROM "{t}" WHERE "{col}" IS NOT NULL LIMIT {SAMPLE_ROWS}')]
                values = [str(v) for v in raw if not isinstance(v, (bytes, bytearray))]
                hit = _score_column(t, col, dtype, values if "BLOB" not in dtype else [])
                if hit is None:
                    ignored.append({"table_name": t, "column_name": col, "data_type": dtype or "ANY",
                                    "recommended_action": _ACTION_NONE})
                else:
                    findings.append({"table_name": t, "column_name": col, "data_type": dtype or "ANY",
                                     "dpdp_category": hit["category"], "category_group": hit["group"], "risk": hit["risk"],
                                     "confidence": hit["confidence"], "match_reason": hit["match_reason"],
                                     "recommended_action": hit["recommended_action"]})
        order = {"high": 0, "medium": 1, "low": 2}
        findings.sort(key=lambda f: (order[f["risk"]], -f["confidence"], f["table_name"], f["column_name"]))
        by_category: dict[str, int] = {}
        for f in findings:
            by_category[f["dpdp_category"]] = by_category.get(f["dpdp_category"], 0) + 1
        return {"source": "dpdp_sample.sql",
                "summary": {"tables_scanned": len(wanted), "columns_scanned": columns, "rows_sampled": rows_sampled,
                            "flagged_columns": len(findings), "high_risk": sum(f["risk"] == "high" for f in findings),
                            "by_category": by_category},
                "findings": findings, "ignored": ignored}
    finally:
        con.close()
