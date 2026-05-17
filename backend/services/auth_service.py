import os
import smtplib
import ssl
from datetime import datetime
from email.message import EmailMessage

from core import OTP_TTL_SECONDS, otp_store, otp_verified_store


def _utc_now() -> datetime:
    return datetime.utcnow()


def _cleanup_expired_auth_state() -> None:
    now = _utc_now()
    expired_otps = [
        email for email, rec in otp_store.items()
        if rec.get("expires_at") and rec["expires_at"] <= now
    ]
    for email in expired_otps:
        otp_store.pop(email, None)

    expired_verified = [
        email for email, expires_at in otp_verified_store.items()
        if expires_at <= now
    ]
    for email in expired_verified:
        otp_verified_store.pop(email, None)


def _send_otp_email(email: str, otp_code: str, purpose: str) -> bool:
    smtp_host = os.getenv("SMTP_HOST", "").strip()
    smtp_port_raw = os.getenv("SMTP_PORT", "587").strip()
    smtp_user = os.getenv("SMTP_USER", "").strip()
    smtp_pass = os.getenv("SMTP_PASS", "").strip()
    smtp_from = os.getenv("SMTP_FROM", "").strip() or smtp_user
    smtp_use_tls = os.getenv("SMTP_USE_TLS", "true").strip().lower() != "false"
    smtp_use_ssl = os.getenv("SMTP_USE_SSL", "false").strip().lower() == "true"

    # Gmail shortcuts: if SMTP_* is not configured but GMAIL_* is configured, use Gmail SMTP.
    gmail_user = os.getenv("GMAIL_USER", "").strip()
    gmail_app_password = os.getenv("GMAIL_APP_PASSWORD", "").strip()
    if not smtp_host and gmail_user and gmail_app_password:
        smtp_host = os.getenv("GMAIL_SMTP_HOST", "smtp.gmail.com").strip() or "smtp.gmail.com"
        smtp_port_raw = os.getenv("GMAIL_SMTP_PORT", "587").strip() or "587"
        smtp_user = gmail_user
        smtp_pass = gmail_app_password
        smtp_from = os.getenv("GMAIL_FROM", "").strip() or gmail_user
        smtp_use_tls = os.getenv("GMAIL_USE_TLS", "true").strip().lower() != "false"
        smtp_use_ssl = os.getenv("GMAIL_USE_SSL", "false").strip().lower() == "true"

    if not smtp_host or not smtp_from:
        return False

    try:
        smtp_port = int(smtp_port_raw)
    except ValueError:
        smtp_port = 587

    subject = os.getenv("AUTH_EMAIL_SUBJECT", "Insight AI | Verification Code").strip() or "Insight AI | Verification Code"
    reason_by_purpose = {
        "login": "sign in",
        "signup": "create your account",
        "forgot_password": "reset your password",
    }
    reason = reason_by_purpose.get(purpose, "verify your email")
    text = (
        f"Your Insight AI OTP is: {otp_code}\n\n"
        f"Use this code to {reason}.\n"
        f"The code expires in {OTP_TTL_SECONDS // 60} minutes.\n"
        "If you did not request this code, you can safely ignore this email."
    )

    msg = EmailMessage()
    msg["From"] = smtp_from
    msg["To"] = email
    msg["Subject"] = subject
    msg.set_content(text)

    try:
        if smtp_use_ssl:
            with smtplib.SMTP_SSL(smtp_host, smtp_port, timeout=15, context=ssl.create_default_context()) as server:
                if smtp_user and smtp_pass:
                    server.login(smtp_user, smtp_pass)
                server.send_message(msg)
        else:
            with smtplib.SMTP(smtp_host, smtp_port, timeout=15) as server:
                if smtp_use_tls:
                    server.starttls(context=ssl.create_default_context())
                if smtp_user and smtp_pass:
                    server.login(smtp_user, smtp_pass)
                server.send_message(msg)
        return True
    except Exception as exc:  # noqa: BLE001
        print(f"OTP email send failed for {email}: {exc}")
        return False
