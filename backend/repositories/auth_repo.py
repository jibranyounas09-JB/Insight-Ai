import uuid
import hashlib
from datetime import datetime, timezone
from typing import Any

from core.db import (
    _as_utc,
    _avatar_from_name,
    _connect,
    _to_compact_text,
)


def _hash_password(password: str) -> str:
    """Hash password using SHA256 (for simplicity, in production use bcrypt)"""
    return hashlib.sha256(password.encode("utf-8")).hexdigest()


def _verify_password(password: str, password_hash: str) -> bool:
    """Verify password against hash"""
    return _hash_password(password) == password_hash


def db_create_user(email: str, name: str, password: str, role: str = "ANALYST") -> dict[str, Any] | None:
    """Create a new user with email and password"""
    conn = _connect()
    if conn is None:
        raise RuntimeError("Database connection failed. Check DATABASE_URL.")

    try:
        with conn.cursor() as cur:
            # Check if user already exists
            cur.execute(
                'SELECT "id" FROM "User" WHERE lower("email") = lower(%s) LIMIT 1',
                (email,),
            )
            if cur.fetchone():
                return None  # User already exists

            user_id = str(uuid.uuid4())
            password_hash = _hash_password(password)
            avatar = _avatar_from_name(name)

            cur.execute(
                '''
                INSERT INTO "User" (
                    "id", "email", "name", "role", "avatar", "passwordHash", 
                    "isEmailVerified", "lastLoginAt", "createdAt", "updatedAt"
                )
                VALUES (%s, %s, %s, %s, %s, %s, TRUE, NOW(), NOW(), NOW())
                RETURNING "id", "email", "name", "role", "avatar"
                ''',
                (user_id, email.lower(), name, role, avatar, password_hash),
            )
            row = cur.fetchone()
            if not row:
                return None

            return {
                "id": str(row["id"]),
                "email": _to_compact_text(row.get("email") or ""),
                "name": _to_compact_text(row.get("name") or ""),
                "role": _to_compact_text(row.get("role") or "ANALYST"),
                "avatar": _to_compact_text(row.get("avatar") or ""),
            }
    except Exception as exc:
        print(f"create user error: {exc}")
        raise
    finally:
        conn.close()


def db_verify_user_credentials(email: str, password: str) -> dict[str, Any] | None:
    """Verify user credentials and return user data if valid"""
    conn = _connect()
    if conn is None:
        return None

    try:
        with conn.cursor() as cur:
            cur.execute(
                '''
                SELECT "id", "email", "name", "role", "avatar", "passwordHash", "googleSub"
                FROM "User"
                WHERE lower("email") = lower(%s)
                LIMIT 1
                ''',
                (email,),
            )
            row = cur.fetchone()
            if not row:
                return None

            password_hash = _to_compact_text(row.get("passwordHash") or "")
            google_sub = _to_compact_text(row.get("googleSub") or "")

            # If user has no password (Google-only account)
            if not password_hash:
                return {"error": "google_only"}

            # Verify password
            if not _verify_password(password, password_hash):
                return None

            # Update last login
            cur.execute(
                'UPDATE "User" SET "lastLoginAt" = NOW(), "updatedAt" = NOW() WHERE "id" = %s',
                (str(row["id"]),),
            )

            return {
                "id": str(row["id"]),
                "email": _to_compact_text(row.get("email") or ""),
                "name": _to_compact_text(row.get("name") or ""),
                "role": _to_compact_text(row.get("role") or "ANALYST"),
                "avatar": _to_compact_text(row.get("avatar") or ""),
            }
    except Exception as exc:
        print(f"verify credentials error: {exc}")
        return None
    finally:
        conn.close()


def db_update_user_password(email: str, new_password: str) -> bool:
    """Update user password"""
    conn = _connect()
    if conn is None:
        return False

    try:
        with conn.cursor() as cur:
            password_hash = _hash_password(new_password)
            cur.execute(
                '''
                UPDATE "User" 
                SET "passwordHash" = %s, "updatedAt" = NOW()
                WHERE lower("email") = lower(%s)
                RETURNING "id"
                ''',
                (password_hash, email),
            )
            row = cur.fetchone()
            return row is not None
    except Exception as exc:
        print(f"update password error: {exc}")
        return False
    finally:
        conn.close()


def db_get_user_by_email(email: str) -> dict[str, Any] | None:
    """Get user by email"""
    conn = _connect()
    if conn is None:
        return None

    try:
        with conn.cursor() as cur:
            cur.execute(
                '''
                SELECT "id", "email", "name", "role", "avatar", "passwordHash", "googleSub"
                FROM "User"
                WHERE lower("email") = lower(%s)
                LIMIT 1
                ''',
                (email,),
            )
            row = cur.fetchone()
            if not row:
                return None

            return {
                "id": str(row["id"]),
                "email": _to_compact_text(row.get("email") or ""),
                "name": _to_compact_text(row.get("name") or ""),
                "role": _to_compact_text(row.get("role") or "ANALYST"),
                "avatar": _to_compact_text(row.get("avatar") or ""),
                "has_password": bool(row.get("passwordHash")),
                "has_google": bool(row.get("googleSub")),
            }
    except Exception as exc:
        print(f"get user error: {exc}")
        return None
    finally:
        conn.close()


def db_delete_user_account(email: str) -> bool:
    """Permanently delete user account and all associated data"""
    conn = _connect()
    if conn is None:
        return False

    try:
        with conn.cursor() as cur:
            cur.execute(
                'DELETE FROM "User" WHERE lower("email") = lower(%s) RETURNING "id"',
                (email,),
            )
            row = cur.fetchone()
            return row is not None
    except Exception as exc:
        print(f"delete user error: {exc}")
        return False
    finally:
        conn.close()
