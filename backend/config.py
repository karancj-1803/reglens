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

# Confidence model (PRD section 7)
W_LLM, W_QUOTE, W_MAP = 0.4, 0.4, 0.2
LOW_CONFIDENCE_THRESHOLD = 0.6

for _d in (CIRCULARS_DIR, CACHE_DIR):
    _d.mkdir(parents=True, exist_ok=True)

# Embeddings. torch and onnxruntime >= 1.19 crash on the dev VM (VMware, import segfault); the
# pinned onnxruntime 1.18.1 loads. Order for "auto": local ONNX MiniLM (if model files are present),
# then Gemini embeddings (cached on disk), then a local TF-IDF fallback.  auto | onnx | gemini | tfidf
EMBED_BACKEND = os.getenv("EMBED_BACKEND", "auto")
MODEL_DIR = Path(os.getenv("EMBED_MODEL_DIR", DATA_DIR / "models" / "all-MiniLM-L6-v2"))
EMBED_MODEL = os.getenv("EMBED_MODEL", "gemini-embedding-001")
