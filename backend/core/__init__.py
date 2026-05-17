from __future__ import annotations

import os
import re
import threading
from datetime import datetime
from pathlib import Path
from typing import Any

from dotenv import load_dotenv

from schemas import JobRecord

BASE_DIR = Path(__file__).resolve().parent.parent

# Always load backend/.env regardless of current working directory.
load_dotenv(BASE_DIR / ".env")
# Also allow environment variables from current shell/root .env to override when present.
load_dotenv()

UPLOAD_DIR = BASE_DIR / "data" / "uploads"
OUTPUT_DIR = BASE_DIR / "data" / "outputs"
SHARE_DIR = BASE_DIR / "data" / "shares"
ALLOWED_EXTENSIONS = {".csv", ".xlsx", ".xls", ".json"}

UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
SHARE_DIR.mkdir(parents=True, exist_ok=True)

jobs: dict[str, JobRecord] = {}
job_lock = threading.Lock()
auth_lock = threading.Lock()

# In-memory store for async training tasks (mirrors jobs/job_lock pattern).
training_tasks: dict[str, dict[str, Any]] = {}
training_lock = threading.Lock()

OTP_TTL_SECONDS = int(os.getenv("AUTH_OTP_TTL_SECONDS", "600"))
OTP_RESEND_SECONDS = int(os.getenv("AUTH_OTP_RESEND_SECONDS", "30"))
OTP_VERIFIED_TTL_SECONDS = int(os.getenv("AUTH_OTP_VERIFIED_TTL_SECONDS", "1800"))
AUTH_ALLOW_DEV_OTP = os.getenv("AUTH_ALLOW_DEV_OTP", "true").strip().lower() != "false"
EMAIL_PATTERN = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")

# In-memory auth stores for OTP flow.
otp_store: dict[str, dict[str, Any]] = {}
otp_verified_store: dict[str, datetime] = {}
