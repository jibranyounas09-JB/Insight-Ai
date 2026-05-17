import uuid
from datetime import datetime, timezone
from typing import Any

from core.db import (
    _as_utc,
    _avatar_from_name,
    _connect,
    _fetch_user_id_by_email,
    _otp_hash,
    _otp_purpose_enum,
    _to_compact_text,
)


def db_get_latest_active_otp(email: str, purpose: str | None = None) -> dict[str, Any] | None:
    conn = _connect()
    if conn is None:
        return None

    try:
        with conn.cursor() as cur:
            sql = (
                'SELECT "id", "purpose"::text AS purpose, "codeHash", "attempts", "expiresAt", "resendAfter", "createdAt" '
                'FROM "OtpCode" '
                'WHERE lower("email") = lower(%s) AND "consumedAt" IS NULL'
            )
            params: list[Any] = [email]
            if purpose:
                sql += ' AND "purpose" = %s'
                params.append(_otp_purpose_enum(purpose))
            sql += ' ORDER BY "createdAt" DESC LIMIT 1'
            cur.execute(sql, params)
            row = cur.fetchone()
            if not row:
                return None
            return {
                "id": str(row["id"]),
                "purpose": _to_compact_text(row.get("purpose") or "").lower(),
                "code_hash": _to_compact_text(row.get("codeHash") or ""),
                "attempts": int(row.get("attempts") or 0),
                "expires_at": _as_utc(row.get("expiresAt")),
                "resend_after": _as_utc(row.get("resendAfter")),
                "created_at": _as_utc(row.get("createdAt")),
            }
    except Exception as exc:  # noqa: BLE001
        print(f"get otp error: {exc}")
        return None
    finally:
        conn.close()


def db_store_otp(email: str, purpose: str, code: str, expires_at: datetime, resend_after: datetime) -> bool:
    conn = _connect()
    if conn is None:
        return False

    try:
        with conn.cursor() as cur:
            user_id = _fetch_user_id_by_email(cur, email)
            cur.execute(
                '''
                INSERT INTO "OtpCode" ("id", "email", "purpose", "codeHash", "attempts", "expiresAt", "resendAfter", "userId", "createdAt")
                VALUES (%s, %s, %s, %s, 0, %s, %s, %s, NOW())
                ''',
                (str(uuid.uuid4()), email, _otp_purpose_enum(purpose), _otp_hash(code), expires_at, resend_after, user_id),
            )
        return True
    except Exception as exc:  # noqa: BLE001
        print(f"store otp error: {exc}")
        return False
    finally:
        conn.close()


def db_verify_and_consume_otp(email: str, code: str, max_attempts: int = 8) -> tuple[bool, str | None]:
    conn = _connect()
    if conn is None:
        return False, "db_unavailable"

    try:
        with conn.cursor() as cur:
            cur.execute(
                '''
                SELECT "id", "codeHash", "attempts", "expiresAt"
                FROM "OtpCode"
                WHERE lower("email") = lower(%s)
                  AND "consumedAt" IS NULL
                ORDER BY "createdAt" DESC
                LIMIT 1
                ''',
                (email,),
            )
            row = cur.fetchone()
            if not row:
                return False, "not_found"

            otp_id = str(row["id"])
            now = datetime.now(timezone.utc)
            expires_at = _as_utc(row.get("expiresAt"))
            attempts = int(row.get("attempts") or 0) + 1

            cur.execute(
                'UPDATE "OtpCode" SET "attempts" = %s WHERE "id" = %s',
                (attempts, otp_id),
            )

            if expires_at is not None and expires_at <= now:
                cur.execute(
                    'UPDATE "OtpCode" SET "consumedAt" = NOW() WHERE "id" = %s',
                    (otp_id,),
                )
                return False, "expired"

            if attempts > max_attempts:
                cur.execute(
                    'UPDATE "OtpCode" SET "consumedAt" = NOW() WHERE "id" = %s',
                    (otp_id,),
                )
                return False, "too_many"

            if _to_compact_text(row.get("codeHash")) != _otp_hash(code):
                return False, "invalid"

            cur.execute(
                'UPDATE "OtpCode" SET "consumedAt" = NOW() WHERE "id" = %s',
                (otp_id,),
            )
            return True, None
    except Exception as exc:  # noqa: BLE001
        print(f"verify otp error: {exc}")
        return False, "db_error"
    finally:
        conn.close()


def db_upsert_google_identity(profile: dict[str, Any]) -> bool:
    email = _to_compact_text(profile.get("email") or "").lower()
    if not email:
        return False

    name = _to_compact_text(profile.get("name") or "Google User")
    google_sub = _to_compact_text(profile.get("sub") or "")

    conn = _connect()
    if conn is None:
        return False

    try:
        with conn.cursor() as cur:
            cur.execute(
                '''
                INSERT INTO "User" (
                    "id", "email", "name", "role", "avatar", "googleSub", "isEmailVerified", "lastLoginAt", "createdAt", "updatedAt"
                )
                VALUES (%s, %s, %s, %s, %s, %s, TRUE, NOW(), NOW(), NOW())
                ON CONFLICT ("email")
                DO UPDATE SET
                  "name" = EXCLUDED."name",
                  "avatar" = EXCLUDED."avatar",
                  "googleSub" = COALESCE(EXCLUDED."googleSub", "User"."googleSub"),
                  "isEmailVerified" = TRUE,
                  "lastLoginAt" = NOW(),
                  "updatedAt" = NOW()
                RETURNING "id"
                ''',
                (str(uuid.uuid4()), email, name, "ANALYST", _avatar_from_name(name), google_sub or None),
            )
            user_row = cur.fetchone()
            if not user_row:
                return False
            user_id = str(user_row["id"])

            if google_sub:
                cur.execute(
                    '''
                    INSERT INTO "OAuthIdentity" (
                        "id", "userId", "provider", "providerUserId", "email", "createdAt", "updatedAt"
                    )
                    VALUES (%s, %s, %s, %s, %s, NOW(), NOW())
                    ON CONFLICT ("provider", "providerUserId")
                    DO UPDATE SET
                      "userId" = EXCLUDED."userId",
                      "email" = EXCLUDED."email",
                      "updatedAt" = NOW()
                    ''',
                    (str(uuid.uuid4()), user_id, "GOOGLE", google_sub, email),
                )

        return True
    except Exception as exc:  # noqa: BLE001
        print(f"upsert google identity error: {exc}")
        return False
    finally:
        conn.close()
