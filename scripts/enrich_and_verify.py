"""Enrich Indian startups from public official websites (respecting robots.txt)
and verify founder email deliverability via live DNS MX, SPF/DMARC, and safe SMTP RCPT checks.

Usage:
    python scripts/enrich_and_verify.py --write
    python scripts/enrich_and_verify.py --write --smtp-probe
"""

from __future__ import annotations

import argparse
import concurrent.futures
import json
import re
import smtplib
import socket
import time
from dataclasses import dataclass, asdict
from pathlib import Path
from typing import Any
from urllib.parse import urljoin, urlparse
from urllib.robotparser import RobotFileParser

import dns.exception
import dns.resolver
import httpx
from bs4 import BeautifulSoup

socket.setdefaulttimeout(4.0)

ROOT = Path(__file__).resolve().parent.parent
DATA_PATH = ROOT / "data" / "indian_startups.json"
USER_AGENT = "ProfferStartupResearchBot/1.0 (+educational-cold-email-assignment)"

EMAIL_REGEX = re.compile(r"[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}")


@dataclass
class DomainVerification:
    domain: str
    has_mx: bool
    mx_records: list[str]
    mail_provider: str
    has_spf: bool
    has_dmarc: bool
    smtp_probe_status: str  # smtp_accepted | catch_all | smtp_rejected | port25_blocked | not_probed | no_mx
    checked_at: str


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


def check_dns_records(domain: str, timeout: float = 4.0) -> tuple[list[str], bool, bool]:
    resolver = dns.resolver.Resolver(configure=True)
    resolver.lifetime = timeout
    resolver.timeout = timeout

    mx_hosts: list[str] = []
    for attempt in range(2):
        try:
            answers = resolver.resolve(domain, "MX", lifetime=timeout)
            sorted_mx = sorted(answers, key=lambda r: r.preference)
            mx_hosts = [str(r.exchange).rstrip(".").lower() for r in sorted_mx]
            break
        except (dns.exception.DNSException, Exception):
            if attempt == 0:
                resolver.nameservers = ["8.8.8.8", "1.1.1.1"]
            mx_hosts = []

    has_spf = False
    try:
        txt_answers = resolver.resolve(domain, "TXT", lifetime=timeout)
        for r in txt_answers:
            txt_val = "".join(part.decode("utf-8", errors="ignore") for part in r.strings).lower()
            if "v=spf1" in txt_val:
                has_spf = True
                break
    except (dns.exception.DNSException, Exception):
        pass

    has_dmarc = False
    try:
        dmarc_answers = resolver.resolve(f"_dmarc.{domain}", "TXT", lifetime=timeout)
        for r in dmarc_answers:
            txt_val = "".join(part.decode("utf-8", errors="ignore") for part in r.strings).lower()
            if "v=dmarc1" in txt_val:
                has_dmarc = True
                break
    except (dns.exception.DNSException, Exception):
        pass

    return mx_hosts, has_spf, has_dmarc


def generate_candidate_emails(full_name: str, domain: str, pattern_hint: str = "first") -> list[dict[str, str]]:
    """Generate ranked candidate corporate email patterns from a founder's name and domain."""
    clean = re.sub(r"[^a-zA-Z\s]", " ", full_name).strip().lower()
    parts = [p for p in clean.split() if p]
    if not parts:
        return []

    first = parts[0]
    last = parts[-1] if len(parts) > 1 else ""
    f_init = first[0]

    raw_patterns: list[tuple[str, str]] = []
    if last:
        raw_patterns = [
            ("first", f"{first}@{domain}"),
            ("first.last", f"{first}.{last}@{domain}"),
            ("f.last", f"{f_init}.{last}@{domain}"),
            ("firstlast", f"{first}{last}@{domain}"),
            ("f", f"{f_init}@{domain}"),
            ("first_last", f"{first}_{last}@{domain}"),
        ]
    else:
        raw_patterns = [("first", f"{first}@{domain}")]

    # Promote the hinted pattern first while preserving deduped order
    hinted = [item for item in raw_patterns if item[0] == pattern_hint]
    others = [item for item in raw_patterns if item[0] != pattern_hint]
    ordered = hinted + others
    seen: set[str] = set()
    result: list[dict[str, str]] = []
    for pat, addr in ordered:
        if addr not in seen:
            seen.add(addr)
            result.append({"pattern": pat, "email": addr})
    return result


def probe_smtp_rcpt(mx_host: str, domain: str, email: str, timeout: float = 4.0) -> str:
    """Non-sending SMTP RCPT TO verification with catch-all detection.
    Never sends an email (no DATA command). Gracefully reports port 25 ISP blocks.
    """
    try:
        with smtplib.SMTP(mx_host, 25, timeout=timeout) as server:
            server.ehlo("verify.proffer-local.example")
            server.mail("verify@proffer-local.example")
            code_target, _ = server.rcpt(email)
            if code_target in (250, 251):
                # Check whether the domain is a catch-all server
                bogus = f"proffer-nonexistent-991827@{domain}"
                code_bogus, _ = server.rcpt(bogus)
                if code_bogus in (250, 251):
                    return "catch_all"
                return "smtp_accepted"
            if 500 <= code_target < 600:
                return "smtp_rejected"
            return f"smtp_code_{code_target}"
    except (socket.timeout, TimeoutError, ConnectionRefusedError, OSError):
        return "port25_blocked"
    except smtplib.SMTPException:
        return "smtp_error"


def check_robots_and_fetch_meta(website: str, client: httpx.Client) -> dict[str, Any]:
    """Respectfully check robots.txt and extract public homepage metadata."""
    parsed = urlparse(website)
    base_url = f"{parsed.scheme}://{parsed.netloc}"
    robots_url = urljoin(base_url, "/robots.txt")

    rp = RobotFileParser()
    robots_allowed = True
    try:
        r_rob = client.get(robots_url, timeout=httpx.Timeout(3.5))
        if r_rob.status_code == 200:
            rp.parse(r_rob.text.splitlines())
            robots_allowed = rp.can_fetch(USER_AGENT, website)
    except Exception:
        robots_allowed = True

    result: dict[str, Any] = {
        "robots_allowed": robots_allowed,
        "http_status": None,
        "site_title": None,
        "meta_description": None,
        "public_emails": [],
    }
    if not robots_allowed:
        return result

    try:
        with client.stream("GET", website, timeout=httpx.Timeout(connect=4.0, read=5.0, write=4.0, pool=4.0)) as resp:
            result["http_status"] = resp.status_code
            if resp.status_code < 400 and "text/html" in resp.headers.get("content-type", ""):
                chunks: list[bytes] = []
                total = 0
                for chunk in resp.iter_bytes():
                    chunks.append(chunk)
                    total += len(chunk)
                    if total >= 256_000:
                        break
                html_text = b"".join(chunks).decode("utf-8", errors="ignore")
                soup = BeautifulSoup(html_text, "html.parser")
                if soup.title and soup.title.string:
                    result["site_title"] = soup.title.string.strip()[:160]
                meta = soup.find("meta", attrs={"name": re.compile(r"^description$", re.I)})
                if not meta:
                    meta = soup.find("meta", attrs={"property": "og:description"})
                if meta and meta.get("content"):
                    result["meta_description"] = str(meta.get("content")).strip()[:280]

                found_emails: set[str] = set()
                for a in soup.find_all("a", href=True):
                    href = str(a["href"])
                    if href.lower().startswith("mailto:"):
                        candidate = href.split(":", 1)[1].split("?")[0].strip().lower()
                        if EMAIL_REGEX.fullmatch(candidate):
                            found_emails.add(candidate)
                for match in EMAIL_REGEX.findall(soup.get_text(" ")):
                    low = match.lower()
                    if not any(low.endswith(ext) for ext in (".png", ".jpg", ".svg", ".webp", ".js", ".css")):
                        found_emails.add(low)
                result["public_emails"] = sorted(found_emails)[:8]
    except Exception as exc:
        result["fetch_error"] = str(exc)[:120]

    return result


def _process_single_startup(
    idx_and_s: tuple[int, dict[str, Any]],
    total: int,
    now_iso: str,
    smtp_probe: bool,
    fetch_web: bool,
) -> tuple[int, dict[str, Any], dict[str, Any]]:
    idx, s = idx_and_s
    domain = s["domain"]
    mx_hosts, has_spf, has_dmarc = check_dns_records(domain)
    provider = infer_mail_provider(mx_hosts)
    has_mx = len(mx_hosts) > 0

    web_info: dict[str, Any] = {}
    if fetch_web:
        with httpx.Client(
            headers={"User-Agent": USER_AGENT},
            follow_redirects=True,
            timeout=httpx.Timeout(connect=3.0, read=4.0, write=3.0, pool=3.0),
        ) as client:
            web_info = check_robots_and_fetch_meta(s["website"], client)

    domain_probe_status = "not_probed" if has_mx else "no_mx"
    verified_pattern_override: str | None = None
    if smtp_probe and has_mx and mx_hosts:
        first_founder = s["founders"][0]
        cands = generate_candidate_emails(
            first_founder["name"], domain, first_founder.get("email_pattern", "first")
        )
        for cand in cands[:4]:
            res_probe = probe_smtp_rcpt(mx_hosts[0], domain, cand["email"])
            domain_probe_status = res_probe
            if res_probe == "smtp_accepted":
                verified_pattern_override = cand["pattern"]
                break
            if res_probe in ("catch_all", "port25_blocked", "smtp_error"):
                break

    s["verification"] = asdict(
        DomainVerification(
            domain=domain,
            has_mx=has_mx,
            mx_records=mx_hosts[:3],
            mail_provider=provider,
            has_spf=has_spf,
            has_dmarc=has_dmarc,
            smtp_probe_status=domain_probe_status,
            checked_at=now_iso,
        )
    )
    if web_info:
        s["web_enrichment"] = web_info

    for f in s["founders"]:
        pat_hint = verified_pattern_override or f.get("email_pattern", "first")
        cands = generate_candidate_emails(f["name"], domain, pat_hint)
        primary = cands[0]["email"] if cands else f"founder@{domain}"
        if verified_pattern_override:
            f["email_pattern"] = verified_pattern_override
        public_emails = web_info.get("public_emails", [])
        exact_public = any(c["email"] in public_emails for c in cands)
        if exact_public:
            v_status = "public_verified"
            conf = 0.96
        elif domain_probe_status == "smtp_accepted":
            v_status = "smtp_verified"
            conf = 0.92
        elif domain_probe_status == "catch_all":
            v_status = "catch_all_mx_verified"
            conf = 0.72
        elif has_mx and has_spf:
            v_status = "mx_spf_verified"
            conf = 0.80
        elif has_mx:
            v_status = "mx_verified"
            conf = 0.72
        else:
            v_status = "unverified_domain"
            conf = 0.25

        f["candidate_emails"] = cands[:4]
        f["primary_email"] = primary
        f["email_verification_status"] = v_status
        f["email_confidence"] = conf

    meta = {
        "has_mx": has_mx,
        "has_spf": has_spf,
        "has_dmarc": has_dmarc,
        "provider": provider,
        "web_ok": bool(web_info.get("http_status") and web_info["http_status"] < 400),
        "founders": len(s["founders"]),
    }
    print(
        f"[{idx:02d}/{total}] {s['name']:18s} | MX={has_mx!s:5s} ({provider:18s}) "
        f"| SPF={has_spf!s:5s} | Web={web_info.get('http_status', '-')}",
        flush=True,
    )
    return idx, s, meta


def enrich_dataset(write: bool = False, smtp_probe: bool = False, fetch_web: bool = True) -> dict[str, Any]:
    startups = json.loads(DATA_PATH.read_text(encoding="utf-8"))
    now_iso = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())

    stats: dict[str, Any] = {
        "startups": len(startups),
        "founders": 0,
        "mx_verified": 0,
        "spf_present": 0,
        "dmarc_present": 0,
        "websites_ok": 0,
        "providers": {},
    }

    total = len(startups)
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        futures = [
            pool.submit(_process_single_startup, (idx, s), total, now_iso, smtp_probe, fetch_web)
            for idx, s in enumerate(startups, 1)
        ]
        ordered: list[tuple[int, dict[str, Any], dict[str, Any]]] = [f.result() for f in futures]

    ordered.sort(key=lambda x: x[0])
    updated_startups = [item[1] for item in ordered]
    for _, _, meta in ordered:
        stats["founders"] += meta["founders"]
        if meta["has_mx"]:
            stats["mx_verified"] += 1
        if meta["has_spf"]:
            stats["spf_present"] += 1
        if meta["has_dmarc"]:
            stats["dmarc_present"] += 1
        if meta["web_ok"]:
            stats["websites_ok"] += 1
        prov = meta["provider"]
        stats["providers"][prov] = stats["providers"].get(prov, 0) + 1

    if write:
        DATA_PATH.write_text(json.dumps(updated_startups, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        print(f"\nUpdated {DATA_PATH}", flush=True)

    print("\nSummary:", json.dumps(stats, indent=2), flush=True)
    return stats


def main() -> None:
    parser = argparse.ArgumentParser(description="Enrich Indian startups & verify founder email DNS/MX.")
    parser.add_argument("--write", action="store_true", help="Persist enrichment & verification back to JSON.")
    parser.add_argument("--smtp-probe", action="store_true", help="Attempt non-sending SMTP RCPT TO check (port 25).")
    parser.add_argument("--no-web", action="store_true", help="Skip homepage HTTP metadata checks.")
    args = parser.parse_args()
    enrich_dataset(write=args.write, smtp_probe=args.smtp_probe, fetch_web=not args.no_web)


if __name__ == "__main__":
    main()
