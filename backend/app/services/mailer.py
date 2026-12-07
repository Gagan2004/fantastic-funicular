"""Safe test-send engine for cold outreach drafts.

Safety guardrail:
During the assignment (SAFE_TEST_MODE=True), real founder emails are NEVER contacted.
Outgoing test sends are delivered exclusively via:
  1. local_outbox: RFC-2822 .eml archive written locally under backend/outbox/
  2. ethereal: Free disposable Ethereal SMTP inbox with live web preview URL
  3. custom_smtp: User-supplied runtime SMTP credentials sending strictly to the user's own address
"""

from __future__ import annotations

import smtplib
import time
from email.message import EmailMessage
from email.utils import make_msgid
from pathlib import Path
from typing import Any

import httpx

from app.config import OUTBOX_DIR, SAFE_TEST_MODE, SAMPLE_CV_PDF_PATH


def build_email_message(
    sender_name: str,
    sender_email: str,
    to_email: str,
    subject: str,
    body: str,
    intended_founder_name: str,
    intended_founder_email: str,
    cv_bytes: bytes | None = None,
    cv_filename: str | None = None,
) -> EmailMessage:
    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = f"{sender_name} <{sender_email}>" if sender_name else sender_email
    msg["To"] = to_email
    msg["Message-ID"] = make_msgid(domain="proffer-test.local")
    msg["X-Proffer-Safe-Test-Mode"] = "true"
    msg["X-Proffer-Intended-Founder"] = f"{intended_founder_name} <{intended_founder_email}>"
    msg.set_content(body)

    if cv_bytes and cv_filename:
        maintype = "application" if cv_filename.lower().endswith(".pdf") else "text"
        subtype = "pdf" if cv_filename.lower().endswith(".pdf") else "plain"
        msg.add_attachment(cv_bytes, maintype=maintype, subtype=subtype, filename=cv_filename)

    return msg


def _resolve_cv_attachment(
    attach_cv: bool,
    cv_file_path: str,
    cv_filename: str,
    cv_bytes_override: bytes | None = None,
) -> tuple[bytes | None, str | None]:
    if not attach_cv:
        return None, None
    if cv_bytes_override:
        return cv_bytes_override, cv_filename or "resume.pdf"
    if cv_file_path and Path(cv_file_path).exists():
        return Path(cv_file_path).read_bytes(), cv_filename or Path(cv_file_path).name
    if SAMPLE_CV_PDF_PATH.exists():
        return SAMPLE_CV_PDF_PATH.read_bytes(), SAMPLE_CV_PDF_PATH.name
    return None, None


def _assert_safe_recipient(recipient: str, founder_email: str, startup_domain: str) -> None:
    if not SAFE_TEST_MODE:
        return
    rec = recipient.strip().lower()
    if not rec or "@" not in rec:
        raise ValueError("A valid test recipient email address is required.")
    if rec == founder_email.strip().lower() or rec.endswith(f"@{startup_domain.lower()}"):
        raise ValueError(
            f"Safety guardrail blocked sending to startup domain '@{startup_domain}'. "
            "Enter your own personal email address for test sends."
        )


def _archive_eml_best_effort(fname: str, raw_bytes: bytes) -> str:
    try:
        OUTBOX_DIR.mkdir(parents=True, exist_ok=True)
        out_path = OUTBOX_DIR / fname
        out_path.write_bytes(raw_bytes)
        return str(out_path)
    except OSError:
        return ""


def send_test_email(
    delivery_mode: str,
    sender_name: str,
    sender_email: str,
    founder: dict[str, Any],
    subject: str,
    body: str,
    attach_cv: bool,
    cv_file_path: str,
    cv_filename: str,
    test_recipient_email: str | None = None,
    smtp_host: str | None = None,
    smtp_port: int = 587,
    smtp_username: str | None = None,
    smtp_password: str | None = None,
    cv_bytes_override: bytes | None = None,
) -> dict[str, Any]:
    startup = founder["startup"]
    cv_bytes, resolved_cv_name = _resolve_cv_attachment(
        attach_cv, cv_file_path, cv_filename, cv_bytes_override=cv_bytes_override
    )

    safe_sender = sender_email.strip() or "candidate@proffer-test.local"
    safe_name = sender_name.strip() or "Proffer Candidate"

    if delivery_mode == "local_outbox":
        to_addr = (test_recipient_email or safe_sender).strip()
        msg = build_email_message(
            sender_name=safe_name,
            sender_email=safe_sender,
            to_email=to_addr,
            subject=subject,
            body=body,
            intended_founder_name=founder["name"],
            intended_founder_email=founder["primary_email"],
            cv_bytes=cv_bytes,
            cv_filename=resolved_cv_name,
        )
        ts = int(time.time())
        fname = f"test_{founder['id']}_{ts}.eml"
        raw_bytes = msg.as_bytes()
        archived_path = _archive_eml_best_effort(fname, raw_bytes)
        return {
            "mode": "local_outbox",
            "delivered_to": to_addr,
            "intended_founder": founder["primary_email"],
            "eml_filename": fname,
            "eml_path": archived_path,
            "eml_bytes": raw_bytes,
            "message_id": msg["Message-ID"],
            "attachment": resolved_cv_name,
            "note": "Saved RFC-2822 .eml (Safe Test Mode: real founder not emailed).",
        }

    if delivery_mode == "ethereal":
        try:
            with httpx.Client(timeout=12.0) as client:
                acc_resp = client.post(
                    "https://api.nodemailer.com/user",
                    json={"requestor": "proffer", "version": "1.0"},
                )
                acc_resp.raise_for_status()
                acc = acc_resp.json()
        except Exception as exc:
            raise RuntimeError(f"Could not provision free Ethereal test inbox: {exc}") from exc

        eth_user = acc["user"]
        eth_pass = acc["pass"]
        eth_host = acc["smtp"]["host"]
        eth_port = int(acc["smtp"]["port"])
        msg = build_email_message(
            sender_name=safe_name,
            sender_email=eth_user,
            to_email=eth_user,
            subject=subject,
            body=body,
            intended_founder_name=founder["name"],
            intended_founder_email=founder["primary_email"],
            cv_bytes=cv_bytes,
            cv_filename=resolved_cv_name,
        )
        with smtplib.SMTP(eth_host, eth_port, timeout=15) as server:
            server.starttls()
            server.login(eth_user, eth_pass)
            server.send_message(msg)

        raw_bytes = msg.as_bytes()
        fname = f"ethereal_{founder['id']}_{int(time.time())}.eml"
        _archive_eml_best_effort(fname, raw_bytes)

        return {
            "mode": "ethereal",
            "delivered_to": eth_user,
            "intended_founder": founder["primary_email"],
            "ethereal_user": eth_user,
            "ethereal_pass": eth_pass,
            "webmail_url": acc.get("web", "https://ethereal.email/messages"),
            "eml_filename": fname,
            "eml_bytes": raw_bytes,
            "message_id": msg["Message-ID"],
            "attachment": resolved_cv_name,
            "note": "Sent via Ethereal free SMTP sandbox (real founder not emailed).",
        }

    if delivery_mode == "custom_smtp":
        target = (test_recipient_email or safe_sender).strip()
        _assert_safe_recipient(target, founder["primary_email"], startup["domain"])
        if not smtp_host or not smtp_username or not smtp_password:
            raise ValueError("Custom SMTP requires smtp_host, smtp_username, and smtp_password at runtime.")

        msg = build_email_message(
            sender_name=safe_name,
            sender_email=smtp_username,
            to_email=target,
            subject=f"[TEST SEND for {startup['name']}] {subject}",
            body=body,
            intended_founder_name=founder["name"],
            intended_founder_email=founder["primary_email"],
            cv_bytes=cv_bytes,
            cv_filename=resolved_cv_name,
        )
        with smtplib.SMTP(smtp_host, smtp_port, timeout=15) as server:
            server.starttls()
            server.login(smtp_username, smtp_password)
            server.send_message(msg)

        raw_bytes = msg.as_bytes()
        fname = f"smtp_{founder['id']}_{int(time.time())}.eml"
        _archive_eml_best_effort(fname, raw_bytes)

        return {
            "mode": "custom_smtp",
            "delivered_to": target,
            "intended_founder": founder["primary_email"],
            "eml_filename": fname,
            "eml_bytes": raw_bytes,
            "message_id": msg["Message-ID"],
            "attachment": resolved_cv_name,
            "note": f"Test email delivered to your inbox ({target}). Real founder not emailed.",
        }

    raise ValueError(f"Unsupported delivery_mode: {delivery_mode}")
