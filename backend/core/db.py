import hashlib
import uuid as _uuid_mod
import os
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from dotenv import load_dotenv

try:
    import psycopg
    from psycopg.rows import dict_row
except Exception:  # noqa: BLE001
    psycopg = None
    dict_row = None

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")
load_dotenv()

def _to_compact_text(value: Any) -> str:
    text = "" if value is None else str(value)
    return text.strip()

def _env_bool(name: str, default: bool) -> bool:
    raw = _to_compact_text(os.getenv(name) or "")
    if not raw:
        return default
    return raw.lower() in {"1", "true", "yes", "on"}

def _database_url() -> str:
    url = _to_compact_text(os.getenv("DATABASE_URL") or "")
    if not url:
        print("WARNING: DATABASE_URL is not set in environment variables")
        print(f"Current working directory: {os.getcwd()}")
        print(f"BASE_DIR: {BASE_DIR}")
        print(f".env file exists: {(BASE_DIR / '.env').exists()}")
    return url

def db_is_ready() -> bool:
    if not _env_bool("PRISMA_DB_PERSISTENCE_ENABLED", True):
        return False
    return bool(psycopg is not None and _database_url())

def _connect():
    if not db_is_ready():
        print(f"db_is_ready() returned False")
        print(f"psycopg available: {psycopg is not None}")
        print(f"DATABASE_URL: {_database_url()}")
        print(f"PRISMA_DB_PERSISTENCE_ENABLED: {_env_bool('PRISMA_DB_PERSISTENCE_ENABLED', True)}")
        return None

    kwargs: dict[str, Any] = {"autocommit": True}
    if dict_row is not None:
        kwargs["row_factory"] = dict_row

    try:
        return psycopg.connect(_database_url(), **kwargs)
    except Exception as exc:  # noqa: BLE001
        print(f"database connection error: {exc}")
        return None

def _as_utc(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)

def _to_iso(value: datetime | None) -> str:
    as_utc = _as_utc(value)
    if as_utc is None:
        return datetime.utcnow().isoformat()
    return as_utc.isoformat()

def _otp_purpose_enum(value: str | None) -> str:
    key = _to_compact_text(value or "login").lower()
    mapping = {
        "login": "LOGIN",
        "signup": "SIGNUP",
        "forgot_password": "FORGOT_PASSWORD",
    }
    return mapping.get(key, "LOGIN")

def _job_status_enum(value: str | None) -> str:
    key = _to_compact_text(value or "queued").lower()
    mapping = {
        "queued": "QUEUED",
        "processing": "PROCESSING",
        "completed": "COMPLETED",
        "failed": "FAILED",
    }
    return mapping.get(key, "QUEUED")

def _model_type_enum(value: str | None) -> str:
    key = _to_compact_text(value or "unsupervised").lower()
    mapping = {
        "supervised": "SUPERVISED",
        "unsupervised": "UNSUPERVISED",
        "timeseries": "TIMESERIES",
    }
    return mapping.get(key, "UNSUPERVISED")

def _otp_hash(code: str) -> str:
    return hashlib.sha256(code.encode("utf-8")).hexdigest()

def _avatar_from_name(name: str) -> str:
    parts = [segment for segment in _to_compact_text(name).split(" ") if segment]
    initials = "".join(part[:1] for part in parts)[:2].upper()
    return initials or "GU"

def _fetch_user_id_by_email(cur, email: str) -> str | None:
    cur.execute(
        'SELECT "id" FROM "User" WHERE lower("email") = lower(%s) LIMIT 1',
        (email,),
    )
    row = cur.fetchone()
    if not row:
        return None
    return str(row["id"])
