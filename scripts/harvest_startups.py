"""Live, ToS-compliant multi-source Indian startup & founder harvester.

Sources (all verified robots.txt-allowed):
1. Y Combinator India (yc-oss.github.io/api/companies/all.json + allowed /companies/<slug>)
2. Peak XV Partners (peakxv.com/sitemap.xml -> /companies/<slug>)
3. Blume Ventures (blume.vc/sitemap-startups-*.xml)
4. Official startup websites (homepage /about /team, checking robots.txt) & GitHub REST API

Usage:
    python -u scripts/harvest_startups.py --yc-limit 55 --peakxv-limit 35 --blume-limit 30 --write
"""

from __future__ import annotations

import argparse
import concurrent.futures
import json
import re
import sys
import threading
import time
from pathlib import Path
from typing import Any
from urllib.parse import urljoin, urlparse
from urllib.robotparser import RobotFileParser

import httpx
from bs4 import BeautifulSoup

ROOT = Path(__file__).resolve().parent.parent
BACKEND_DIR = ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.models import AIConfig
from app.services.cv_parser import (
    COMPANY_PATTERNS,
    INTEREST_PATTERNS,
    SCHOOL_PATTERNS,
    SKILL_PATTERNS,
    _match_terms,
)
from app.services.llm_provider import ProviderError, call_gemini_json, call_ollama_json
from pydantic import BaseModel, Field

DATA_PATH = ROOT / "data" / "indian_startups.json"
USER_AGENT = "ProfferStartupResearchBot/1.0 (+educational-cold-email-assignment)"

INDIA_CITY_MAP = {
    "bengaluru": "Bengaluru",
    "bangalore": "Bengaluru",
    "mumbai": "Mumbai",
    "delhi": "Delhi NCR",
    "new delhi": "Delhi NCR",
    "gurugram": "Delhi NCR",
    "gurgaon": "Delhi NCR",
    "noida": "Delhi NCR",
    "hyderabad": "Hyderabad",
    "chennai": "Chennai",
    "pune": "Pune",
    "kolkata": "Kolkata",
    "ahmedabad": "Ahmedabad",
    "jaipur": "Jaipur",
}

BAD_DOMAINS = {
    "linkedin.com",
    "twitter.com",
    "x.com",
    "facebook.com",
    "instagram.com",
    "youtube.com",
    "ycombinator.com",
    "peakxv.com",
    "blume.vc",
    "miranj.in",
    "github.com",
}


class RobotsGuard:
    """Thread-safe per-host robots.txt checker supporting RFC 9309 `*` wildcards."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._cache: dict[str, tuple[RobotFileParser, list[tuple[bool, str]]]] = {}

    @staticmethod
    def _extract_wildcard_rules(lines: list[str]) -> list[tuple[bool, str]]:
        rules: list[tuple[bool, str]] = []
        in_star = False
        for raw in lines:
            ln = raw.split("#", 1)[0].strip()
            if not ln or ":" not in ln:
                continue
            k, v = [p.strip() for p in ln.split(":", 1)]
            kl = k.lower()
            if kl == "user-agent":
                in_star = v == "*"
            elif in_star and kl in ("allow", "disallow") and v and "*" in v:
                rules.append((kl == "allow", v))
        return rules

    @staticmethod
    def _matches_wildcard(pattern: str, path_and_query: str) -> bool:
        regex = "^" + re.escape(pattern).replace(r"\*", ".*")
        return re.match(regex, path_and_query) is not None

    def can_fetch(self, url: str, client: httpx.Client) -> bool:
        parsed = urlparse(url)
        host = f"{parsed.scheme}://{parsed.netloc}"
        with self._lock:
            entry = self._cache.get(host)
        if entry is None:
            rp = RobotFileParser()
            lines: list[str] = []
            try:
                r = client.get(f"{host}/robots.txt", timeout=4.0)
                if r.status_code == 200:
                    lines = r.text.splitlines()
                    rp.parse(lines)
                else:
                    rp.parse([])
            except Exception:
                rp.parse([])
            entry = (rp, self._extract_wildcard_rules(lines))
            with self._lock:
                self._cache[host] = entry

        rp, wildcards = entry
        path_q = parsed.path or "/"
        if parsed.query:
            path_q = f"{path_q}?{parsed.query}"
        for allowed, pat in sorted(wildcards, key=lambda x: len(x[1]), reverse=True):
            if self._matches_wildcard(pat, path_q):
                return allowed
        return rp.can_fetch(USER_AGENT, url)


ROBOTS = RobotsGuard()
_THREAD_LOCAL = threading.local()


def get_thread_client() -> httpx.Client:
    c = getattr(_THREAD_LOCAL, "client", None)
    if c is None:
        c = httpx.Client(
            headers={"User-Agent": USER_AGENT},
            follow_redirects=True,
            timeout=httpx.Timeout(connect=4.0, read=6.0, write=4.0, pool=4.0),
        )
        _THREAD_LOCAL.client = c
    return c


def normalize_domain(website: str) -> str:
    if not website:
        return ""
    if not website.startswith(("http://", "https://")):
        website = "https://" + website
    netloc = urlparse(website).netloc.lower().strip()
    if netloc.startswith("www."):
        netloc = netloc[4:]
    netloc = netloc.split(":")[0]
    if not netloc or "." not in netloc or netloc in BAD_DOMAINS:
        return ""
    return netloc


def normalize_website(website: str, domain: str) -> str:
    if website and website.startswith(("http://", "https://")):
        return website.rstrip("/")
    return f"https://{domain}"


def normalize_city(raw: str) -> str:
    low = (raw or "").lower()
    for token, canonical in INDIA_CITY_MAP.items():
        if token in low:
            return canonical
    if "india" in low:
        return "Bengaluru"
    cleaned = (raw or "").strip()
    return cleaned if len(cleaned) <= 32 else "Global / India"


def slugify(val: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "-", val.lower()).strip("-")
    return s[:48] or "item"


def infer_stage_from_yc_batch(batch: str, team_size: int | None) -> str:
    m = re.search(r"20(\d{2})", batch or "")
    yr = 2000 + int(m.group(1)) if m else 2022
    if yr >= 2024:
        return "Seed"
    if yr >= 2021:
        return "Series A" if (team_size or 0) < 80 else "Series B"
    if (team_size or 0) >= 200:
        return "Growth"
    return "Series B"


def map_sector(raw_tags: list[str], raw_industry: str, text: str) -> str:
    blob = " ".join(raw_tags + [raw_industry, text]).lower()
    if any(k in blob for k in ["fintech", "payment", "upi", "bank", "lending", "credit", "insur"]):
        return "Fintech"
    if any(k in blob for k in ["developer tool", "devtools", "api", "graphql", "sdk", "open source", "ci/cd"]):
        return "Developer Tools"
    if any(k in blob for k in ["ai", "llm", "machine learning", "voice", "nlp", "computer vision", "generative"]):
        return "AI & ML"
    if any(k in blob for k in ["space", "satellite", "ev", "electric", "climate", "solar", "battery", "robotics"]):
        return "DeepTech & Climate"
    if any(k in blob for k in ["health", "medical", "diagnostic", "clinic", "pharma", "bio"]):
        return "HealthTech"
    if any(k in blob for k in ["logistics", "supply chain", "freight", "fleet", "agri"]):
        return "Logistics & Supply Chain"
    if any(k in blob for k in ["saas", "b2b", "enterprise", "hr", "crm", "compliance"]):
        return "B2B SaaS"
    if any(k in blob for k in ["edtech", "education", "learning", "school"]):
        return "EdTech"
    return "Consumer & Commerce"


class BioExtractionPayload(BaseModel):
    education_schools: list[str] = Field(default_factory=list)
    past_companies: list[str] = Field(default_factory=list)
    skills: list[str] = Field(default_factory=list)
    interests: list[str] = Field(default_factory=list)


def extract_founder_facts(
    bio: str,
    company_context: str,
    ai_provider: str = "deterministic",
    ollama_model: str = "llama3.2:3b",
    gemini_key: str | None = None,
) -> tuple[list[dict[str, Any]], list[dict[str, str]], list[str], list[str]]:
    """Extract education, past companies, skills, and interests strictly from harvested prose."""
    full_text = f"{bio}\n{company_context}".strip()
    schools = _match_terms(bio, SCHOOL_PATTERNS)
    companies = _match_terms(bio, COMPANY_PATTERNS)
    skills = _match_terms(full_text, SKILL_PATTERNS)
    interests = _match_terms(bio, INTEREST_PATTERNS)

    if ai_provider in {"ollama", "gemini"} and bio.strip():
        cfg = AIConfig(
            provider=ai_provider,  # type: ignore[arg-type]
            ollama_model=ollama_model,
            gemini_api_key=gemini_key,
        )
        sys_p = "Extract ONLY entities explicitly present in the bio text. Do not invent schools, companies, or skills."
        usr_p = f"Bio:\n{bio[:1200]}\nContext:\n{company_context[:400]}\nReturn JSON with education_schools, past_companies, skills, interests."
        try:
            if ai_provider == "ollama":
                res, _ = call_ollama_json(usr_p, sys_p, BioExtractionPayload, cfg, max_retries=0)
            else:
                res, _ = call_gemini_json(usr_p, sys_p, BioExtractionPayload, cfg, max_retries=0)
            schools = list(dict.fromkeys(schools + res.education_schools))[:4]
            companies = list(dict.fromkeys(companies + res.past_companies))[:5]
            skills = list(dict.fromkeys(skills + res.skills))[:10]
            interests = list(dict.fromkeys(interests + res.interests))[:6]
        except ProviderError:
            pass

    edu_objs = [{"school": s, "degree": "Alum", "field": "Listed in public bio"} for s in schools[:4]]
    comp_objs = [{"company": c, "role": "Prior experience"} for c in companies[:5]]
    return edu_objs, comp_objs, skills[:10], interests[:6]


def fetch_yc_india(limit: int, client: httpx.Client) -> list[dict[str, Any]]:
    print(f"[YC] Fetching yc-oss active India index (limit={limit})...", flush=True)
    all_c = client.get("https://yc-oss.github.io/api/companies/all.json", timeout=15.0).json()
    india = [
        x
        for x in all_c
        if x.get("status") == "Active"
        and (
            "India" in (x.get("regions") or [])
            or any(
                tok in (x.get("all_locations") or "").lower()
                for tok in ["india", "bengaluru", "bangalore", "mumbai", "delhi", "gurgaon", "gurugram", "hyderabad", "chennai", "pune"]
            )
        )
    ]
    # Prefer recent batches and recognizable websites first, while keeping diverse batches
    india.sort(key=lambda x: (int(x.get("launched_at") or 0), int(x.get("team_size") or 0)), reverse=True)
    candidates = india[: max(limit * 2, limit)]

    harvested: list[dict[str, Any]] = []

    def _one(item: dict[str, Any]) -> dict[str, Any] | None:
        c = get_thread_client()
        slug = item.get("slug")
        if not slug:
            return None
        url = f"https://www.ycombinator.com/companies/{slug}"
        if not ROBOTS.can_fetch(url, c):
            return None
        try:
            r = c.get(url, timeout=8.0)
            if r.status_code != 200:
                return None
            soup = BeautifulSoup(r.text, "html.parser")
            dp = soup.find(attrs={"data-page": True})
            if not dp:
                return None
            comp = json.loads(dp["data-page"]).get("props", {}).get("company", {})
            domain = normalize_domain(comp.get("website") or item.get("website") or "")
            if not domain:
                return None
            founders_raw = [f for f in comp.get("founders", []) if f.get("full_name")]
            if not founders_raw:
                return None

            one_liner = (comp.get("one_liner") or item.get("one_liner") or "").strip()
            long_desc = (comp.get("long_description") or "").strip()
            tags = list(dict.fromkeys((comp.get("tags") or []) + (item.get("tags") or [])))
            city = normalize_city(comp.get("city") or item.get("all_locations") or "Bengaluru")
            batch = comp.get("batch_name") or item.get("batch") or ""
            stage = infer_stage_from_yc_batch(batch, comp.get("team_size"))
            sector = map_sector(tags, item.get("industry") or "", f"{one_liner} {long_desc}")

            founders_out = []
            for f in founders_raw:
                fname = f["full_name"].strip()
                fbio = (f.get("founder_bio") or "").strip()
                if not fbio:
                    fbio = f"{f.get('title') or 'Founder'} at {comp.get('name', item['name'])}, building {one_liner}"
                edu, comps, skills, interests = extract_founder_facts(fbio, f"{one_liner} {long_desc} {' '.join(tags)}")
                founders_out.append(
                    {
                        "id": f"{slugify(fname)}-{slug[:18]}",
                        "name": fname,
                        "role": (f.get("title") or "Founder").strip(),
                        "city": city,
                        "bio": fbio[:500],
                        "education": edu,
                        "past_companies": comps,
                        "skills": skills,
                        "interests": interests,
                        "email_pattern": "first",
                    }
                )

            return {
                "id": slugify(comp.get("name") or slug),
                "name": (comp.get("name") or item["name"]).strip(),
                "domain": domain,
                "website": normalize_website(comp.get("website") or "", domain),
                "hq_city": city,
                "stage": stage,
                "sector": sector,
                "founded_year": comp.get("year_founded"),
                "one_liner": one_liner or long_desc[:180],
                "thesis_tags": tags[:6],
                "hiring_focus": ["Engineering", "Product"] if item.get("isHiring") else [],
                "github_url": comp.get("github_url") or "",
                "source_type": "live_harvested",
                "source_notes": f"Harvested from YC Directory ({batch})" if batch else "Harvested from YC Directory",
                "source_urls": [url],
                "founders": founders_out,
            }
        except Exception:
            return None

    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        for res in pool.map(_one, candidates):
            if res is not None:
                harvested.append(res)
                if len(harvested) >= limit:
                    break

    print(f"[YC] Harvested {len(harvested)} active India startups.", flush=True)
    return harvested


def fetch_peakxv(limit: int, client: httpx.Client) -> list[dict[str, Any]]:
    print(f"[PeakXV] Reading peakxv.com/sitemap.xml (limit={limit})...", flush=True)
    sm_url = "https://www.peakxv.com/sitemap.xml"
    if not ROBOTS.can_fetch(sm_url, client):
        return []
    xml = client.get(sm_url, timeout=12.0).text
    urls = [u for u in re.findall(r"<loc>(.*?)</loc>", xml) if "/companies/" in u]
    sample_urls = urls[: max(limit * 3, 90)]
    harvested: list[dict[str, Any]] = []

    def _one(url: str) -> dict[str, Any] | None:
        c = get_thread_client()
        if not ROBOTS.can_fetch(url, c):
            return None
        try:
            r = c.get(url, timeout=8.0)
            if r.status_code != 200:
                return None
            soup = BeautifulSoup(r.text, "html.parser")
            kv: dict[str, str] = {}
            founders_list: list[str] = []
            for el in soup.find_all(["div", "span", "p", "h2", "h3"]):
                txt = el.get_text(" ", strip=True)
                if txt in ("Website", "sector", "Founded", "current Stage", "region") and el.parent:
                    parts = [p.strip() for p in el.parent.get_text("|", strip=True).split("|") if p.strip()]
                    if len(parts) >= 2:
                        kv[txt] = parts[1]
                elif txt in ("Founders", "Founder") and el.parent:
                    parts = [p.strip() for p in el.parent.get_text("|", strip=True).split("|") if p.strip()]
                    founders_list = [p for p in parts[1:] if len(p.split()) >= 2 and len(p) < 50]

            if "india" not in kv.get("region", "").lower():
                return None
            domain = normalize_domain(kv.get("Website", ""))
            if not domain or not founders_list:
                return None

            h1 = soup.find("h1")
            name = h1.get_text(" ", strip=True) if h1 else url.rstrip("/").split("/")[-1].replace("-", " ").title()
            desc_el = h1.find_next("p") if h1 else None
            one_liner = desc_el.get_text(" ", strip=True)[:220] if desc_el else f"India startup backed by Peak XV in {kv.get('sector', 'Tech')}."
            sector_raw = kv.get("sector", "Technology")
            stage = kv.get("current Stage", "Seed")
            if stage.lower() == "venture":
                stage = "Series A"
            founded_yr = int(kv["Founded"]) if kv.get("Founded", "").isdigit() else None

            founders_out = []
            for fname in founders_list[:4]:
                bio = f"Co-founder at {name}, building {one_liner}"
                edu, comps, skills, interests = extract_founder_facts(bio, f"{sector_raw} {one_liner}")
                founders_out.append(
                    {
                        "id": f"{slugify(fname)}-{slugify(name)[:14]}",
                        "name": fname,
                        "role": "Co-founder",
                        "city": "Bengaluru",
                        "bio": bio,
                        "education": edu,
                        "past_companies": comps,
                        "skills": skills,
                        "interests": interests,
                        "email_pattern": "first",
                    }
                )

            return {
                "id": slugify(name),
                "name": name,
                "domain": domain,
                "website": normalize_website(kv.get("Website", ""), domain),
                "hq_city": "Bengaluru",
                "stage": stage,
                "sector": map_sector([sector_raw], sector_raw, one_liner),
                "founded_year": founded_yr,
                "one_liner": one_liner,
                "thesis_tags": [t for t in [sector_raw, "Peak XV Portfolio"] if t],
                "hiring_focus": ["Engineering", "Product"],
                "github_url": "",
                "source_type": "live_harvested",
                "source_notes": "Harvested from Peak XV public portfolio",
                "source_urls": [url],
                "founders": founders_out,
            }
        except Exception:
            return None

    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        for res in pool.map(_one, sample_urls):
            if res is not None:
                harvested.append(res)
                if len(harvested) >= limit:
                    break

    print(f"[PeakXV] Harvested {len(harvested)} India startups.", flush=True)
    return harvested


def fetch_blume(limit: int, client: httpx.Client) -> list[dict[str, Any]]:
    print(f"[Blume] Reading blume.vc/sitemap-startups-1.xml (limit={limit})...", flush=True)
    sm_url = "https://blume.vc/sitemap-startups-1.xml"
    if not ROBOTS.can_fetch(sm_url, client):
        return []
    xml = client.get(sm_url, timeout=12.0).text
    urls = re.findall(r"<loc>(.*?)</loc>", xml)[: max(limit * 2, 50)]
    harvested: list[dict[str, Any]] = []

    def _one(url: str) -> dict[str, Any] | None:
        c = get_thread_client()
        if not ROBOTS.can_fetch(url, c):
            return None
        try:
            r = c.get(url, timeout=8.0)
            if r.status_code != 200:
                return None
            soup = BeautifulSoup(r.text, "html.parser")
            website_href = ""
            for a in soup.find_all("a", href=True):
                if "website" in a.get_text(" ", strip=True).lower():
                    cand = a["href"]
                    if normalize_domain(cand):
                        website_href = cand
                        break
            domain = normalize_domain(website_href)
            if not domain:
                return None

            founders_list: list[str] = []
            for h in soup.find_all(["h2", "h3"]):
                if h.get_text(" ", strip=True) in ("Founders", "Founder") and h.parent:
                    parts = [p.strip() for p in h.parent.get_text("|", strip=True).split("|") if p.strip()]
                    founders_list = [p for p in parts[1:] if len(p.split()) >= 2 and len(p) < 50]
                    break
            if not founders_list:
                return None

            h1 = soup.find("h1")
            name = h1.get_text(" ", strip=True) if h1 else url.rstrip("/").split("/")[-1].replace("-", " ").title()
            page_text = soup.get_text(" | ", strip=True)
            city = normalize_city(page_text[:400])
            meta = soup.find("meta", attrs={"name": re.compile(r"^description$", re.I)})
            one_liner = (
                str(meta.get("content")).strip()[:220]
                if meta and meta.get("content")
                else f"Indian startup backed by Blume Ventures."
            )
            sector = map_sector([], "", f"{page_text[:400]} {one_liner}")

            founders_out = []
            for fname in founders_list[:4]:
                bio = f"Co-founder at {name}, building {one_liner}"
                edu, comps, skills, interests = extract_founder_facts(bio, one_liner)
                founders_out.append(
                    {
                        "id": f"{slugify(fname)}-{slugify(name)[:14]}",
                        "name": fname,
                        "role": "Co-founder",
                        "city": city,
                        "bio": bio,
                        "education": edu,
                        "past_companies": comps,
                        "skills": skills,
                        "interests": interests,
                        "email_pattern": "first",
                    }
                )

            return {
                "id": slugify(name),
                "name": name,
                "domain": domain,
                "website": normalize_website(website_href, domain),
                "hq_city": city,
                "stage": "Seed",
                "sector": sector,
                "founded_year": None,
                "one_liner": one_liner,
                "thesis_tags": ["Blume Portfolio", sector],
                "hiring_focus": ["Engineering", "Product"],
                "github_url": "",
                "source_type": "live_harvested",
                "source_notes": "Harvested from Blume Ventures public portfolio",
                "source_urls": [url],
                "founders": founders_out,
            }
        except Exception:
            return None

    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        for res in pool.map(_one, urls):
            if res is not None:
                harvested.append(res)
                if len(harvested) >= limit:
                    break

    print(f"[Blume] Harvested {len(harvested)} India startups.", flush=True)
    return harvested


def enrich_with_official_site_and_github(startup: dict[str, Any]) -> dict[str, Any]:
    """Respectfully enrich from the startup's own homepage + optional GitHub org API."""
    client = get_thread_client()
    website = startup["website"]
    if ROBOTS.can_fetch(website, client):
        try:
            with client.stream("GET", website, timeout=httpx.Timeout(connect=3.0, read=4.0, write=3.0, pool=3.0)) as resp:
                if resp.status_code < 400 and "text/html" in resp.headers.get("content-type", ""):
                    chunks = []
                    total = 0
                    for ch in resp.iter_bytes():
                        chunks.append(ch)
                        total += len(ch)
                        if total >= 160_000:
                            break
                    html = b"".join(chunks).decode("utf-8", errors="ignore")
                    soup = BeautifulSoup(html, "html.parser")
                    site_skills = _match_terms(soup.get_text(" ")[:5000], SKILL_PATTERNS)
                    if site_skills:
                        startup["thesis_tags"] = list(dict.fromkeys(startup["thesis_tags"] + site_skills))[:6]
                        for f in startup["founders"]:
                            f["skills"] = list(dict.fromkeys(f["skills"] + site_skills))[:10]
                    if website not in startup["source_urls"]:
                        startup["source_urls"].append(website)
        except Exception:
            pass

    gh_url = startup.get("github_url", "")
    if gh_url and "github.com/" in gh_url:
        org = urlparse(gh_url).path.strip("/").split("/")[0]
        if org:
            try:
                r = client.get(f"https://api.github.com/orgs/{org}/repos?per_page=5&sort=stars", timeout=4.0)
                if r.status_code == 200:
                    langs = [repo.get("language") for repo in r.json() if repo.get("language")]
                    if langs:
                        startup["thesis_tags"] = list(dict.fromkeys(startup["thesis_tags"] + langs))[:6]
                        for f in startup["founders"]:
                            f["skills"] = list(dict.fromkeys(f["skills"] + langs))[:10]
                        startup["source_urls"].append(f"https://github.com/{org}")
            except Exception:
                pass
    startup.pop("github_url", None)
    return startup


def harvest_all(yc_limit: int, peakxv_limit: int, blume_limit: int, write: bool) -> list[dict[str, Any]]:
    now_iso = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    with httpx.Client(
        headers={"User-Agent": USER_AGENT},
        follow_redirects=True,
        timeout=httpx.Timeout(connect=4.0, read=8.0, write=4.0, pool=4.0),
    ) as client:
        yc_items = fetch_yc_india(yc_limit, client) if yc_limit > 0 else []
        px_items = fetch_peakxv(peakxv_limit, client) if peakxv_limit > 0 else []
        bl_items = fetch_blume(blume_limit, client) if blume_limit > 0 else []

        # Deduplicate by root domain, merging source_urls when overlapping
        by_domain: dict[str, dict[str, Any]] = {}
        for item in yc_items + px_items + bl_items:
            dom = item["domain"]
            if dom not in by_domain:
                item["harvested_at"] = now_iso
                by_domain[dom] = item
            else:
                existing = by_domain[dom]
                for su in item["source_urls"]:
                    if su not in existing["source_urls"]:
                        existing["source_urls"].append(su)

        deduped = list(by_domain.values())
        print(f"[Harvest] Deduplicated to {len(deduped)} unique domains. Enriching sites & GitHub...", flush=True)

        with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
            enriched = list(pool.map(enrich_with_official_site_and_github, deduped))

    total_founders = sum(len(s["founders"]) for s in enriched)
    print(f"[Harvest] Complete: {len(enriched)} startups, {total_founders} founders.", flush=True)

    if write:
        DATA_PATH.write_text(json.dumps(enriched, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        print(f"[Harvest] Wrote {DATA_PATH}", flush=True)

    return enriched


def main() -> None:
    parser = argparse.ArgumentParser(description="Live ToS-safe Indian startup & founder harvester.")
    parser.add_argument("--yc-limit", type=int, default=55)
    parser.add_argument("--peakxv-limit", type=int, default=35)
    parser.add_argument("--blume-limit", type=int, default=25)
    parser.add_argument("--write", action="store_true")
    args = parser.parse_args()
    harvest_all(args.yc_limit, args.peakxv_limit, args.blume_limit, args.write)


if __name__ == "__main__":
    main()
