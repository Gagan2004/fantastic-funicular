"""Runtime configuration for Proffer.
Zero API keys or database passwords are ever stored in or committed to this repository.
Optional runtime overrides (e.g., DATABASE_URL, SMTP, or Gemini key) can be supplied via
environment variables, gitignored local .env, or per-session UI settings.
"""

from __future__ import annotations

import os
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent.parent
BACKEND_DIR = ROOT_DIR / "backend"


def _load_local_dotenv() -> None:
    """Optionally load gitignored .env from project root into os.environ (without overwriting)."""
    env_path = ROOT_DIR / ".env"
    if not env_path.exists():
        return
    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        key = k.strip()
        val = v.strip().strip('"').strip("'")
        if key and val and key not in os.environ:
            os.environ[key] = val


_load_local_dotenv()

IS_VERCEL = bool(os.getenv("VERCEL") or os.getenv("VERCEL_ENV"))

# Prefer backend/data inside isolated serverless service root, falling back to repo-level data/
DATA_DIR = (BACKEND_DIR / "data") if (BACKEND_DIR / "data" / "indian_startups.json").exists() else (ROOT_DIR / "data")
STARTUPS_JSON_PATH = DATA_DIR / "indian_startups.json"
SAMPLE_CV_PDF_PATH = DATA_DIR / "sample_cv.pdf"
SAMPLE_CV_TXT_PATH = DATA_DIR / "sample_cv.txt"

_DEFAULT_DB = "/tmp/proffer/proffer.db" if IS_VERCEL else str(BACKEND_DIR / "proffer.db")
_DEFAULT_OUTBOX = "/tmp/proffer/outbox" if IS_VERCEL else str(BACKEND_DIR / "outbox")
_DEFAULT_UPLOADS = "/tmp/proffer/uploads" if IS_VERCEL else str(BACKEND_DIR / "uploads")

DB_PATH = Path(os.getenv("PROFFER_DB_PATH", _DEFAULT_DB))
OUTBOX_DIR = Path(os.getenv("PROFFER_OUTBOX_DIR", _DEFAULT_OUTBOX))
UPLOADS_DIR = Path(os.getenv("PROFFER_UPLOADS_DIR", _DEFAULT_UPLOADS))

if IS_VERCEL and "HF_HOME" not in os.environ:
    os.environ["HF_HOME"] = "/tmp/hf_cache"

# Hard safety guardrail for the assignment: never send emails to real founder addresses.
SAFE_TEST_MODE = os.getenv("PROFFER_SAFE_TEST_MODE", "true").lower() in {"1", "true", "yes"}

DEFAULT_OLLAMA_URL = os.getenv("OLLAMA_BASE_URL", "http://localhost:11434")
DEFAULT_OLLAMA_MODEL = os.getenv("OLLAMA_MODEL", "llama3.2:3b")
DEFAULT_GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-2.5-flash")
DEFAULT_HF_MODEL = os.getenv("HF_LOCAL_MODEL", "Qwen/Qwen2.5-0.5B-Instruct")
EMBEDDING_MODEL_ID = "sentence-transformers/all-MiniLM-L6-v2"


def get_database_url() -> str:
    """Return Postgres connection URL (Supabase / Neon) if configured, else empty string (uses SQLite)."""
    for env_name in ("DATABASE_URL", "POSTGRES_URL", "POSTGRES_PRISMA_URL", "SUPABASE_DB_URL"):
        val = (os.getenv(env_name) or "").strip()
        if val.startswith(("postgres://", "postgresql://")):
            if val.startswith("postgres://"):
                val = "postgresql://" + val[len("postgres://") :]
            return val
    return ""


def get_cors_origins() -> list[str]:
    raw = (os.getenv("PROFFER_CORS_ORIGINS") or "*").strip()
    if not raw or raw == "*":
        return ["*"]
    return [o.strip() for o in raw.split(",") if o.strip()]


def get_gemini_api_key() -> str:
    """Read optional runtime Gemini key from environment / gitignored .env (never stored in repo)."""
    return (os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY") or "").strip()
