"""Central configuration. All paths and provider switches live here."""
import os
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")

DATA_DIR = ROOT / "data"
CIRCULARS_DIR = DATA_DIR / "circulars"
CACHE_DIR = DATA_DIR / "cache"
DB_URL = os.getenv("DATABASE_URL", f"sqlite:///{(DATA_DIR / 'reglens.db').as_posix()}")

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "")
GROQ_API_KEY = os.getenv("GROQ_API_KEY", "")
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-2.5-flash")
GROQ_MODEL = os.getenv("GROQ_MODEL", "llama-3.3-70b-versatile")

# gemini | groq | cache_only
LLM_PRIMARY = os.getenv("LLM_PRIMARY", "gemini")
LLM_FALLBACK = os.getenv("LLM_FALLBACK", "groq")
LLM_TIMEOUT_S = float(os.getenv("LLM_TIMEOUT_S", "60"))

# Demo-only tools (the hallucination tripwire injects fake findings). Set DEMO_TOOLS=0 for real use.
DEMO_TOOLS = os.getenv("DEMO_TOOLS", "1") == "1"

# Authentication. AUTH_REQUIRED=0 turns enforcement off (tests and local scripts only): the API then
# trusts the legacy X-Role header. Tokens are HMAC-signed with AUTH_SECRET (generated into
# data/.auth_secret on first run when unset) and expire after AUTH_TOKEN_TTL_H hours.
AUTH_REQUIRED = os.getenv("AUTH_REQUIRED", "1") == "1"
AUTH_SECRET = os.getenv("AUTH_SECRET", "")
AUTH_TOKEN_TTL_H = float(os.getenv("AUTH_TOKEN_TTL_H", "12"))
# Accounts seeded on first start when the users table is empty. In demo mode the password defaults to
# "reglens-demo"; otherwise set SEED_PASSWORD or no account is created.
SEED_PASSWORD = os.getenv("SEED_PASSWORD") or ("reglens-demo" if DEMO_TOOLS else "")

# Confidence model (PRD section 7)
W_LLM, W_QUOTE, W_MAP = 0.4, 0.4, 0.2
LOW_CONFIDENCE_THRESHOLD = 0.6
# Bulk approval of routine findings: a Covered finding whose quote is verbatim in the PDF and whose
# confidence is at least this. Callers may raise it, never lower it.
BULK_APPROVE_MIN_CONFIDENCE = float(os.getenv("BULK_APPROVE_MIN_CONFIDENCE", "0.9"))

for _d in (CIRCULARS_DIR, CACHE_DIR):
    _d.mkdir(parents=True, exist_ok=True)

# Embeddings. torch and onnxruntime >= 1.19 crash on the dev VM (VMware, import segfault); the
# pinned onnxruntime 1.18.1 loads. Order for "auto": local ONNX MiniLM (if model files are present),
# then Gemini embeddings (cached on disk), then a local TF-IDF fallback.  auto | onnx | gemini | tfidf
EMBED_BACKEND = os.getenv("EMBED_BACKEND", "auto")
MODEL_DIR = Path(os.getenv("EMBED_MODEL_DIR", DATA_DIR / "models" / "all-MiniLM-L6-v2"))
EMBED_MODEL = os.getenv("EMBED_MODEL", "gemini-embedding-001")
