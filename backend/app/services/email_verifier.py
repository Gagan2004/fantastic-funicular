"""Live founder email pattern generation & DNS MX / SPF / DMARC / SMTP verification."""

from __future__ import annotations

import re
import smtplib
import socket
import time
from typing import Any

import dns.exception
import dns.resolver


def infer_mail_provider(mx_hosts: list[str]) -> str:
    joined = " ".join(mx_hosts).lower()
    if not joined:
        return "None"
    if "google" in joined or "aspmx" in joined or "smtp.google" in joined:
        return "Google Workspace"
    if "outlook" in joined or "protection.outlook" in joined:
        return "Microsoft 365"
    if "zoho" in joined:
        return "Zoho Mail"
    if "mimecast" in joined:
        return "Mimecast"
    if "pphosted" in joined or "proofpoint" in joined:
        return "Proofpoint"
    if "titan" in joined:
        return "Titan Mail"
    return mx_hosts[0]


def generate_candidate_emails(full_name: str, domain: str, pattern_hint: str = "first") -> list[dict[str, str]]:
    clean = re.sub(r"[^a-zA-Z\s]", " ", full_name).strip().lower()
    parts = [p for p in clean.split() if p]
    if not parts:
        return []
    first = parts[0]
    last = parts[-1] if len(parts) > 1 else ""
    f_init = first[0]

    raw_patterns: list[tuple[str, str]]
    if last:
        raw_patterns = [
            ("first", f"{first}@{domain}"),
            ("first.last", f"{first}.{last}@{domain}"),
            ("f.last", f"{f_init}.{last}@{domain}"),
            ("firstlast", f"{first}{last}@{domain}"),
            ("f", f"{f_init}@{domain}"),
        ]
    else:
        raw_patterns = [("first", f"{first}@{domain}")]

    ordered = [p for p in raw_patterns if p[0] == pattern_hint] + [
        p for p in raw_patterns if p[0] != pattern_hint
    ]
    seen: set[str] = set()
    out: list[dict[str, str]] = []
    for pat, addr in ordered:
        if addr not in seen:
            seen.add(addr)
            out.append({"pattern": pat, "email": addr})
    return out


def check_dns_records(domain: str, timeout: float = 4.0) -> tuple[list[str], bool, bool]:
    resolver = dns.resolver.Resolver(configure=True)
    resolver.lifetime = timeout
    resolver.timeout = timeout

    mx_hosts: list[str] = []
    for attempt in range(2):
        try:
            answers = resolver.resolve(domain, "MX", lifetime=timeout)
            mx_hosts = [str(r.exchange).rstrip(".").lower() for r in sorted(answers, key=lambda r: r.preference)]
            break
        except (dns.exception.DNSException, Exception):
            if attempt == 0:
                resolver.nameservers = ["8.8.8.8", "1.1.1.1"]
            mx_hosts = []

    has_spf = False
    try:
        for r in resolver.resolve(domain, "TXT"):
            txt = "".join(part.decode("utf-8", errors="ignore") for part in r.strings).lower()
            if "v=spf1" in txt:
                has_spf = True
                break
    except (dns.exception.DNSException, Exception):
        pass

    has_dmarc = False
    try:
        for r in resolver.resolve(f"_dmarc.{domain}", "TXT"):
            txt = "".join(part.decode("utf-8", errors="ignore") for part in r.strings).lower()
            if "v=dmarc1" in txt:
                has_dmarc = True
                break
    except (dns.exception.DNSException, Exception):
        pass

    return mx_hosts, has_spf, has_dmarc


def probe_smtp_rcpt(mx_host: str, domain: str, email: str, timeout: float = 3.0) -> str:
    try:
        with smtplib.SMTP(mx_host, 25, timeout=timeout) as server:
            server.ehlo("verify.proffer-local.example")
            server.mail("verify@proffer-local.example")
            code, _ = server.rcpt(email)
            if code in (250, 251):
                bogus = f"proffer-nonexistent-991827@{domain}"
                code_b, _ = server.rcpt(bogus)
                return "catch_all" if code_b in (250, 251) else "smtp_accepted"
            if 500 <= code < 600:
                return "smtp_rejected"
            return f"smtp_code_{code}"
    except (socket.timeout, TimeoutError, ConnectionRefusedError, OSError):
        return "port25_blocked"
    except smtplib.SMTPException:
        return "smtp_error"


def verify_founder_live(
    founder_name: str,
    domain: str,
    pattern_hint: str = "first",
    run_smtp_probe: bool = True,
) -> dict[str, Any]:
    candidates = generate_candidate_emails(founder_name, domain, pattern_hint)
    primary = candidates[0]["email"] if candidates else f"founder@{domain}"

    mx_hosts, has_spf, has_dmarc = check_dns_records(domain)
    has_mx = len(mx_hosts) > 0
    provider = infer_mail_provider(mx_hosts)

    smtp_status = "no_mx"
    if has_mx and mx_hosts:
        if run_smtp_probe:
            for cand in candidates[:4]:
                res_probe = probe_smtp_rcpt(mx_hosts[0], domain, cand["email"])
                smtp_status = res_probe
                if res_probe == "smtp_accepted":
                    primary = cand["email"]
                    break
                if res_probe in ("catch_all", "port25_blocked", "smtp_error"):
                    break
        else:
            smtp_status = "not_probed"

    if smtp_status == "smtp_accepted":
        status, conf = "smtp_verified", 0.92
    elif smtp_status == "catch_all":
        status, conf = "catch_all_mx_verified", 0.72
    elif has_mx and has_spf:
        status, conf = "mx_spf_verified", 0.80
    elif has_mx:
        status, conf = "mx_verified", 0.72
    else:
        status, conf = "unverified_domain", 0.25

    return {
        "primary_email": primary,
        "candidate_emails": candidates,
        "email_verification_status": status,
        "email_confidence": conf,
        "verification": {
            "domain": domain,
            "has_mx": has_mx,
            "mx_records": mx_hosts[:3],
            "mail_provider": provider,
            "has_spf": has_spf,
            "has_dmarc": has_dmarc,
            "smtp_probe_status": smtp_status,
            "checked_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        },
    }
