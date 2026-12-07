"""CV text extraction (PDF / DOCX / TXT) and context-aware structured fact extraction.

Combines:
1. Structural CV section segmentation (Experience, Education, Certifications, Projects, Skills, Interests)
2. Line-level negative-cue filtering (prevents certifications/courses/tools from polluting Past Companies)
3. Structural employer, school, certification, and skill extraction (extracts real unlisted details)
4. ONNX all-MiniLM-L6-v2 contextual line disambiguation for heading-less/ambiguous CVs
5. Optional Ollama / Gemini / Local HF extraction with post-LLM grounding guard
"""

from __future__ import annotations

import io
import logging
import re
from functools import lru_cache
from typing import Any

import numpy as np
import pdfplumber
from docx import Document
from pypdf import PdfReader

from urllib.parse import urlparse

from app.models import AIConfig, CandidateFacts, CandidateLink
from app.services.llm_provider import (
    ProviderError,
    call_gemini_json,
    call_hf_local_json,
    call_ollama_json,
)

logger = logging.getLogger(__name__)

SCHOOL_PATTERNS = [
    "IIT Bombay", "IIT Delhi", "IIT Madras", "IIT Kanpur", "IIT Kharagpur",
    "IIT Roorkee", "IIT Guwahati", "IIT Hyderabad", "IIT Jodhpur", "IIT BHU",
    "BITS Pilani", "NIT Surathkal", "NIT Warangal", "NIT Trichy", "NIT Kurukshetra",
    "IIIT Hyderabad", "IIIT Bangalore", "IIIT Delhi", "NSUT", "NSIT Delhi",
    "DTU", "Delhi Technological University", "Jadavpur University", "Anna University",
    "PES University", "Manipal Institute of Technology", "VIT", "SRCC", "IIM Ahmedabad",
    "IIM Bangalore", "IIM Calcutta", "IIM Lucknow", "IIM Indore", "ISB Hyderabad",
    "FMS Delhi", "XLRI", "Stanford University", "Carnegie Mellon University",
    "Georgia Institute of Technology", "Cornell University", "ETH Zurich",
    "University of Mumbai", "Mumbai University", "Bangalore University", "Delhi University",
]

COMPANY_PATTERNS = [
    "Razorpay", "Flipkart", "Swiggy", "Zomato", "Amazon", "Google", "Microsoft",
    "Meta", "Facebook", "Adobe", "Oracle", "Rubrik", "Uber", "Ola", "Paytm",
    "PhonePe", "Freshworks", "Zoho", "InMobi", "McKinsey", "Bain", "BCG",
    "Goldman Sachs", "J.P. Morgan", "JP Morgan", "Morgan Stanley", "ISRO",
    "Nvidia", "Samsung", "Qualcomm", "Intuit", "Nutanix", "Atlassian",
    "BrowserStack", "Postman", "Chargebee", "Groww", "Zepto", "Cred", "CRED",
    "Meesho", "ShareChat", "TCS", "Infosys", "IBM", "SAP", "Twitter",
]

SKILL_PATTERNS = [
    "Python", "TypeScript", "JavaScript", "Go", "Golang", "Rust", "Java", "C++",
    "React", "Next.js", "Node.js", "FastAPI", "Django", "PostgreSQL", "Redis",
    "Kubernetes", "Docker", "AWS", "GCP", "Azure", "SQL", "PyTorch", "TensorFlow", "ONNX",
    "LLMs", "AI Agents", "Generative AI", "NLP", "Speech Recognition", "Voice AI",
    "Computer Vision", "Distributed Systems", "Microservices", "GraphQL", "Kafka",
    "UPI", "Payments", "Fintech", "Product Management", "Product Strategy",
    "Growth", "B2B SaaS", "Embedded Systems", "Firmware", "Robotics",
    "Data Science", "MLOps", "Security", "APIs", "System Architecture",
]

INTEREST_PATTERNS = [
    "Open Source", "Open-Source", "Hackathons", "Indic AI", "Indic Voice AI",
    "Fintech Infrastructure", "Developer Tools", "Running", "Marathon",
    "Half-Marathon", "Chess", "Cricket", "Badminton", "Cycling", "Tennis",
    "Reading", "Writing", "Photography", "Robotics", "Space", "Climate",
    "Design Systems", "Startups", "Mentoring", "Entrepreneurship Cell",
]

INDIAN_CITIES = [
    "Bengaluru", "Bangalore", "Mumbai", "Delhi NCR", "Delhi", "New Delhi",
    "Gurugram", "Gurgaon", "Noida", "Hyderabad", "Chennai", "Pune",
    "Kolkata", "Ahmedabad", "Jaipur", "Kochi",
]

SECTION_ALIASES: list[tuple[str, tuple[str, ...]]] = [
    (
        "certifications",
        (
            "certifications",
            "certificates",
            "licenses & certifications",
            "licenses and certifications",
            "licenses",
            "courses",
            "courses & certifications",
            "training & certifications",
            "credentials",
            "online courses",
        ),
    ),
    (
        "experience",
        (
            "experience",
            "work experience",
            "professional experience",
            "employment",
            "employment history",
            "career history",
            "work history",
            "internships",
            "industry experience",
        ),
    ),
    (
        "education",
        (
            "education",
            "academic background",
            "academics",
            "academic qualifications",
            "qualifications",
            "educational background",
        ),
    ),
    (
        "projects",
        (
            "projects",
            "projects & open source",
            "personal projects",
            "academic projects",
            "key projects",
            "open source",
        ),
    ),
    (
        "skills",
        (
            "skills",
            "technical skills",
            "core competencies",
            "tech stack",
            "skills & tools",
            "tools & technologies",
        ),
    ),
    (
        "leadership_interests",
        (
            "leadership",
            "leadership & interests",
            "interests",
            "hobbies",
            "activities",
            "extracurricular",
            "extracurricular activities",
            "organizations",
            "volunteering",
            "achievements",
        ),
    ),
]

CERTIFICATION_CUES_RE = re.compile(
    r"\b(?:"
    r"certif(?:ied|icate|ication|ications)|coursera|udemy|edx|udacity|nanodegree|"
    r"credential|license|licensing|badge|bootcamp|specialization|professional certificate|"
    r"cloud practitioner|solutions architect|associate cloud engineer|data analytics certificate|"
    r"aws certified|google cloud|google analytics|google career|oracle certified|"
    r"azure fundamentals|scrum master|pmp|cfa"
    r")\b",
    re.IGNORECASE,
)

NON_EMPLOYER_CUES_RE = re.compile(
    r"\b(?:"
    r"clone|inspired by|google colab|google sheets|google docs|google maps|google drive|"
    r"oracle db|oracle sql|oracle database|microsoft office|ms office|ms excel|powerpoint|"
    r"hackathon|techfest|competition|contest|workshop|webinar|fellowship applicant"
    r")\b",
    re.IGNORECASE,
)

ROLE_TITLE_WORDS_RE = re.compile(
    r"\b(?:"
    r"engineer|developer|intern|internship|manager|analyst|scientist|lead|founder|"
    r"co-founder|consultant|designer|architect|associate|director|vp|president|"
    r"trainee|fellow|researcher|specialist|officer|head|executive|coordinator|sde|swe|pm"
    r")\b",
    re.IGNORECASE,
)

DEGREE_WORDS_RE = re.compile(
    r"\b(?:"
    r"b\.?tech|b\.?e\.?|b\.?s\.?|b\.?sc|b\.?com|b\.?a\.?|m\.?tech|m\.?e\.?|m\.?s\.?|"
    r"m\.?sc|m\.?b\.?a|ph\.?d|bachelor|master|pgdm|pgdim|diploma|high school|class xii|cgpa|cpi|gpa"
    r")\b",
    re.IGNORECASE,
)

INSTITUTION_WORDS_RE = re.compile(
    r"\b(?:"
    r"university|institute|college|school|iit|nit|iiit|bits|iim|isb|dtu|nsut|nsit|vit|"
    r"academy|polytechnic|fms|xlri|srcc"
    r")\b",
    re.IGNORECASE,
)

DATE_ONLY_RE = re.compile(
    r"^(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+)?\d{4}(?:\s*[-–—]\s*(?:present|current|(?:[a-z]+\s+)?\d{4}))?$",
    re.IGNORECASE,
)


def extract_text_and_links_from_upload(filename: str, content: bytes) -> tuple[str, list[str]]:
    """Extract readable text plus any embedded PDF/DOCX hyperlink URIs."""
    low = filename.lower()
    embedded_urls: list[str] = []

    if low.endswith(".pdf"):
        parts: list[str] = []
        try:
            with pdfplumber.open(io.BytesIO(content)) as pdf:
                for page in pdf.pages:
                    txt = page.extract_text() or ""
                    if txt.strip():
                        parts.append(txt)
                    for hl in getattr(page, "hyperlinks", []) or []:
                        uri = hl.get("uri")
                        if isinstance(uri, str) and uri.strip():
                            embedded_urls.append(uri.strip())
        except Exception:
            parts = []

        try:
            reader = PdfReader(io.BytesIO(content))
            for page in reader.pages:
                if not parts:
                    txt = page.extract_text() or ""
                    if txt.strip():
                        parts.append(txt)
                annots = page.get("/Annots") or []
                for annot in annots:
                    try:
                        obj = annot.get_object()
                        action = obj.get("/A")
                        if action and "/URI" in action:
                            embedded_urls.append(str(action["/URI"]).strip())
                    except Exception:
                        continue
        except Exception:
            pass
        return "\n".join(parts).strip(), list(dict.fromkeys(embedded_urls))

    if low.endswith(".docx"):
        doc = Document(io.BytesIO(content))
        lines = [p.text.strip() for p in doc.paragraphs if p.text.strip()]
        try:
            for rel in doc.part.rels.values():
                if "hyperlink" in str(rel.reltype).lower() and getattr(rel, "target_ref", ""):
                    embedded_urls.append(str(rel.target_ref).strip())
        except Exception:
            pass
        return "\n".join(lines).strip(), list(dict.fromkeys(embedded_urls))

    return content.decode("utf-8", errors="ignore").strip(), []


def extract_text_from_upload(filename: str, content: bytes) -> str:
    text, _ = extract_text_and_links_from_upload(filename, content)
    return text


def _match_terms(text: str, candidates: list[str]) -> list[str]:
    found: list[str] = []
    seen_lower: set[str] = set()
    for term in candidates:
        pattern = r"(?<![A-Za-z0-9])" + re.escape(term) + r"(?![A-Za-z0-9])"
        if re.search(pattern, text, flags=re.IGNORECASE):
            norm = term.lower()
            if norm not in seen_lower:
                seen_lower.add(norm)
                found.append(term)
    return found


def _normalize_city(city: str) -> str:
    low = city.lower().strip()
    if low == "bangalore":
        return "Bengaluru"
    if low in {"gurgaon", "gurugram", "noida", "delhi", "new delhi"}:
        return "Delhi NCR"
    return city


def _detect_heading(line: str) -> str | None:
    """Detect if a resume line is a section heading and map to canonical section name."""
    cleaned = re.sub(r"^[#*\-\s]+|[:\-\s]+$", "", line).strip()
    if not cleaned or len(cleaned) > 48 or len(cleaned.split()) > 5:
        return None
    low = cleaned.lower()
    for sec_name, aliases in SECTION_ALIASES:
        if low in aliases:
            return sec_name
    return None


def segment_cv_sections(raw_text: str) -> dict[str, list[str]]:
    """Split raw CV text into canonical sections while preserving line order."""
    sections: dict[str, list[str]] = {
        "header": [],
        "experience": [],
        "education": [],
        "certifications": [],
        "projects": [],
        "skills": [],
        "leadership_interests": [],
    }
    current = "header"
    for raw_ln in raw_text.splitlines():
        ln = raw_ln.strip()
        if not ln:
            continue
        heading = _detect_heading(ln)
        if heading:
            current = heading
            continue
        # Also support inline prefix like "Skills: Python, SQL" or "Certifications: AWS..."
        inline_match = re.match(r"^([A-Za-z &/]{3,28}):\s+(.+)$", ln)
        if inline_match:
            maybe_heading = _detect_heading(inline_match.group(1))
            if maybe_heading:
                sections[maybe_heading].append(inline_match.group(2).strip())
                continue
        sections[current].append(ln)
    return sections


_CONTEXT_PROTOTYPES = {
    "employment": "Worked as a full-time employee, software engineer, intern, manager, or analyst at a company or startup",
    "certification": "Earned an online certification, professional certificate, course badge, or license from a provider",
    "education": "Studied for a university degree, bachelor, master, B.Tech, MBA, or college diploma",
    "project": "Built a personal software project, open-source tool, hackathon entry, or side application",
}


@lru_cache(maxsize=1)
def _get_prototype_embeddings() -> tuple[Any, dict[str, np.ndarray]] | None:
    try:
        from app.services.matcher import _get_embedder

        embedder = _get_embedder()
        if embedder is None:
            return None
        keys = list(_CONTEXT_PROTOTYPES.keys())
        vecs = embedder.encode([_CONTEXT_PROTOTYPES[k] for k in keys])
        return embedder, {k: vecs[i] for i, k in enumerate(keys)}
    except Exception as exc:
        logger.debug("ONNX line disambiguator unavailable: %s", exc)
        return None


def classify_line_context_onnx(line: str) -> str | None:
    """Use ONNX all-MiniLM-L6-v2 to classify an ambiguous/unheaded CV line semantically."""
    bundle = _get_prototype_embeddings()
    if bundle is None:
        return None
    embedder, proto_vecs = bundle
    try:
        vec = embedder.encode([line])[0]
        scores = {label: float(vec @ pvec) for label, pvec in proto_vecs.items()}
        best_label = max(scores, key=scores.get)  # type: ignore[arg-type]
        return best_label
    except Exception:
        return None


def _clean_entity_fragment(text: str) -> str:
    """Strip dates, locations, bullet markers, and parenthetical metadata from an entity name."""
    s = text.strip("•-* \t,;:|—–")
    s = re.sub(r"\((?:19|20)\d{2}.*?\)", "", s)
    s = re.sub(r"\((?:Present|Current|Remote|Bengaluru|Bangalore|Mumbai|Delhi|Hyderabad|Chennai|Pune|India)\)", "", s, flags=re.IGNORECASE)
    s = re.sub(r",?\s*(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{4}.*$", "", s, flags=re.IGNORECASE)
    s = re.sub(r",?\s*(?:19|20)\d{2}\s*[-–—].*$", "", s)
    return s.strip("•-* \t,;:|—–")


def _extract_company_from_experience_line(line: str) -> list[str]:
    """Extract real company names (listed or unlisted) from a single Experience line."""
    if CERTIFICATION_CUES_RE.search(line) or NON_EMPLOYER_CUES_RE.search(line):
        return []

    is_bullet = line.startswith(("•", "-", "*"))
    cleaned = line.lstrip("•-* \t")

    # Skip pure responsibility bullets unless they look like "Company — Role"
    has_sep = any(sep in cleaned for sep in (" — ", " – ", " | ", " - "))
    if is_bullet and not has_sep and not re.search(r"\b(?:intern|engineer|analyst|manager|at)\b", cleaned, re.I):
        return []

    found: list[str] = []

    # Pattern A: "<Left> — <Right>" / "|" / "–" / " - "
    sep_parts = re.split(r"\s+(?:—|–|\||-)\s+", cleaned, maxsplit=2)
    if len(sep_parts) >= 2:
        left = _clean_entity_fragment(sep_parts[0])
        right = _clean_entity_fragment(sep_parts[1])
        left_is_role = bool(ROLE_TITLE_WORDS_RE.search(left))
        right_is_role = bool(ROLE_TITLE_WORDS_RE.search(right))

        candidate = ""
        if right_is_role and not left_is_role and 2 <= len(left) <= 55:
            candidate = left
        elif left_is_role and not right_is_role and 2 <= len(right) <= 55:
            candidate = right
        if candidate and not DATE_ONLY_RE.match(candidate) and not DEGREE_WORDS_RE.search(candidate):
            # Split off trailing ", Role" if e.g. "Razorpay, Software Engineer"
            candidate = candidate.split(",")[0].strip()
            if 2 <= len(candidate) <= 48 and len(candidate.split()) <= 5:
                found.append(candidate)

    # Pattern B: "<Role> at <Company>"
    if not found:
        at_match = re.search(
            r"\b(?:worked|interned|engineer|developer|intern|analyst|manager|lead|consultant|scientist|architect)\s+(?:at|with)\s+([A-Z][A-Za-z0-9.&' -]{1,42}?)(?=$|,|\s*\(|\s+(?:in|from|on|building|working|using|for)\b)",
            cleaned,
        )
        if at_match:
            cand = _clean_entity_fragment(at_match.group(1))
            if cand and not CERTIFICATION_CUES_RE.search(cand) and not INSTITUTION_WORDS_RE.search(cand):
                found.append(cand)

    # Pattern C: Known company patterns on non-bullet employer header lines inside Experience
    if not found and not is_bullet:
        for comp in _match_terms(cleaned, COMPANY_PATTERNS):
            found.append(comp)

    return found


def _extract_school_from_education_line(line: str) -> list[str]:
    """Extract real school/university names (listed or unlisted) from an Education line."""
    if CERTIFICATION_CUES_RE.search(line):
        return []
    cleaned = line.lstrip("•-* \t")
    matched_known = _match_terms(cleaned, SCHOOL_PATTERNS)
    if matched_known:
        return matched_known

    # Structural extraction for unlisted colleges/universities
    sep_parts = re.split(r"\s*(?:—|–|\||,)\s*", cleaned)
    for part in sep_parts:
        cand = _clean_entity_fragment(part)
        if not cand or len(cand) < 3 or len(cand) > 65:
            continue
        if INSTITUTION_WORDS_RE.search(cand) and not DEGREE_WORDS_RE.match(cand):
            return [cand]
    return []


def _extract_certifications(sections: dict[str, list[str]], raw_text: str) -> list[str]:
    """Extract real certifications/courses cleanly without polluting past_companies."""
    certs: list[str] = []
    seen: set[str] = set()

    def _add_cert(line: str) -> None:
        cleaned = re.sub(r"^[•\-*\s]+", "", line).strip()
        # Split multi-cert comma/pipe lines only if they look like a flat list of certs
        if " | " in cleaned and len(cleaned) > 70:
            chunks = [c.strip() for c in cleaned.split("|")]
        else:
            chunks = [cleaned]
        for ch in chunks:
            ch_clean = re.sub(r"\s*\((?:Credential|ID|Issued).*?\)$", "", ch, flags=re.IGNORECASE).strip(" ,;-")
            if 5 <= len(ch_clean) <= 110 and not ch_clean.lower().startswith(("http", "www.")):
                key = ch_clean.lower()
                if key not in seen:
                    seen.add(key)
                    certs.append(ch_clean)

    for ln in sections["certifications"]:
        _add_cert(ln)

    for sec_name, lines in sections.items():
        if sec_name == "certifications":
            continue
        for ln in lines:
            if CERTIFICATION_CUES_RE.search(ln):
                _add_cert(ln)

    # Also catch unstructured single-line mentions if not captured
    if not certs and CERTIFICATION_CUES_RE.search(raw_text):
        for ln in raw_text.splitlines():
            if CERTIFICATION_CUES_RE.search(ln):
                _add_cert(ln)

    return certs[:10]


def _extract_skills_from_section(skill_lines: list[str], full_text: str) -> list[str]:
    """Extract listed skills from the Skills section plus known SKILL_PATTERNS across CV."""
    skills = _match_terms(full_text, SKILL_PATTERNS)
    seen = {s.lower() for s in skills}

    for ln in skill_lines:
        clean = ln.lstrip("•-* \t")
        # Strip category prefix like "Languages:" or "Frameworks:"
        if ":" in clean and len(clean.split(":", 1)[0].split()) <= 3:
            clean = clean.split(":", 1)[1]
        for tok in re.split(r"[,|/•]+", clean):
            item = tok.strip()
            if 2 <= len(item) <= 32 and len(item.split()) <= 3:
                if not DATE_ONLY_RE.match(item) and not item.lower().startswith("http"):
                    if item.lower() not in seen:
                        seen.add(item.lower())
                        skills.append(item)
    return skills[:18]


def _disambiguate_unstructured_cv(raw_text: str) -> tuple[list[str], list[str], list[str]]:
    """Handle heading-less CVs/bios using sentence/line cues + ONNX MiniLM-L6-v2 context classifier."""
    companies: list[str] = []
    schools: list[str] = []
    certs: list[str] = []

    # Split prose into clauses/sentences as well as lines
    clauses: list[str] = []
    for ln in raw_text.splitlines():
        ln = ln.strip()
        if not ln:
            continue
        parts = re.split(r"(?<=[.;])\s+|\s+\band\s+(?=(?:later\s+)?(?:worked|interned|completed|earned|studied))", ln)
        clauses.extend(p.strip() for p in parts if p.strip())

    for cl in clauses:
        if CERTIFICATION_CUES_RE.search(cl):
            certs.append(cl[:100])
            continue
        if NON_EMPLOYER_CUES_RE.search(cl):
            continue

        has_comp_hint = bool(_match_terms(cl, COMPANY_PATTERNS)) or bool(
            re.search(r"\b(?:worked|interned|engineer|developer|manager|analyst)\s+(?:at|with)\s+[A-Z]", cl)
        )
        has_edu_hint = bool(_match_terms(cl, SCHOOL_PATTERNS)) or bool(DEGREE_WORDS_RE.search(cl))

        if has_edu_hint:
            for sc in _extract_school_from_education_line(cl):
                if sc not in schools:
                    schools.append(sc)
            if not has_comp_hint:
                continue

        if has_comp_hint:
            ctx = classify_line_context_onnx(cl)
            if ctx in ("certification", "project"):
                if ctx == "certification":
                    certs.append(cl[:100])
                continue
            # Require either explicit employment verb/role or ONNX classification == employment
            if ctx == "employment" or re.search(r"\b(?:worked|interned)\s+at\b", cl, re.IGNORECASE):
                extracted = _extract_company_from_experience_line(cl)
                if not extracted:
                    extracted = _match_terms(cl, COMPANY_PATTERNS)
                for c in extracted:
                    if c not in companies:
                        companies.append(c)

    return schools, companies, certs


URL_EXPLICIT_RE = re.compile(r"https?://[^\s<>()\"']+", re.IGNORECASE)
BARE_PROFILE_URL_RE = re.compile(
    r"(?<![A-Za-z0-9@._-])"
    r"(?:www\.)?"
    r"(?:github\.com|linkedin\.com|leetcode\.com|huggingface\.co|kaggle\.com|"
    r"codeforces\.com|codechef\.com|hackerrank\.com|medium\.com|dev\.to|"
    r"scholar\.google\.[a-z.]+|arxiv\.org|x\.com|twitter\.com)"
    r"/[A-Za-z0-9._~:/?#\[\]@!$&'()*+,;=%-]+",
    re.IGNORECASE,
)


def _classify_link(url: str, custom_label: str = "") -> CandidateLink | None:
    cleaned = url.strip().rstrip(".,;:|)>]}'\"")
    if not cleaned:
        return None
    if cleaned.lower().startswith(("mailto:", "tel:", "javascript:", "data:")):
        return None
    if not cleaned.lower().startswith(("http://", "https://")):
        cleaned = f"https://{cleaned}"

    parsed = urlparse(cleaned)
    host = parsed.netloc.lower()
    if not host or "." not in host or host in {"localhost", "127.0.0.1"}:
        return None
    if host.startswith("www."):
        host = host[4:]
    path = parsed.path.rstrip("/")

    if "github.com" in host:
        cat = "GitHub"
        slug = path.strip("/")
        default_lbl = f"github.com/{slug}" if slug else "GitHub"
    elif "linkedin.com" in host:
        cat = "LinkedIn"
        slug = path.strip("/")
        default_lbl = f"linkedin.com/{slug}" if slug else "LinkedIn"
    elif any(d in host for d in ("leetcode.com", "codeforces.com", "codechef.com", "hackerrank.com", "kaggle.com", "huggingface.co")):
        cat = "Coding & ML"
        default_lbl = f"{host}{path}" if path else host
    elif any(d in host for d in ("medium.com", "substack.com", "dev.to", "hashnode", "arxiv.org", "scholar.google")):
        cat = "Writing & Research"
        default_lbl = f"{host}{path}" if path else host
    elif host in ("x.com", "twitter.com"):
        cat = "Social"
        slug = path.strip("/")
        default_lbl = f"@{slug}" if slug and "/" not in slug else f"{host}{path}"
    else:
        cat = "Portfolio & Web"
        default_lbl = f"{host}{path}" if path else host

    label = (custom_label or "").strip() or default_lbl
    if len(label) > 64:
        label = label[:61] + "..."
    return CandidateLink(label=label, url=cleaned, category=cat)


def extract_structured_links(raw_text: str, extra_urls: list[str] | None = None) -> list[CandidateLink]:
    candidates: list[str] = list(extra_urls or [])
    candidates.extend(URL_EXPLICIT_RE.findall(raw_text))
    candidates.extend(BARE_PROFILE_URL_RE.findall(raw_text))

    out: list[CandidateLink] = []
    seen_urls: set[str] = set()
    for raw_u in candidates:
        item = _classify_link(raw_u)
        if not item:
            continue
        canon = item.url.rstrip("/").lower().replace("http://", "https://").replace("://www.", "://")
        if canon not in seen_urls:
            seen_urls.add(canon)
            out.append(item)
    return out[:12]


def extract_facts_deterministic(
    raw_text: str,
    answers: dict[str, Any] | None = None,
    extra_urls: list[str] | None = None,
) -> CandidateFacts:
    answers = answers or {}
    lines = [ln.strip() for ln in raw_text.splitlines() if ln.strip()]

    # Name heuristic: first non-empty line without @ or digits if short
    inferred_name = ""
    if lines:
        first = lines[0]
        if "@" not in first and len(first.split()) <= 5 and not re.search(r"\d{4}", first):
            inferred_name = first

    email_match = re.search(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", raw_text)
    inferred_email = email_match.group(0) if email_match else ""

    sections = segment_cv_sections(raw_text)
    has_structured_sections = any(
        sections[k] for k in ("experience", "education", "certifications", "projects", "skills")
    )

    certifications = _extract_certifications(sections, raw_text)
    schools: list[str] = []
    companies: list[str] = []

    if has_structured_sections:
        for ln in sections["education"]:
            for sc in _extract_school_from_education_line(ln):
                if sc not in schools:
                    schools.append(sc)
        # Also allow degree lines in header if education section was omitted
        if not schools:
            for ln in sections["header"]:
                if DEGREE_WORDS_RE.search(ln) or INSTITUTION_WORDS_RE.search(ln):
                    for sc in _extract_school_from_education_line(ln):
                        if sc not in schools:
                            schools.append(sc)

        for ln in sections["experience"]:
            for comp in _extract_company_from_experience_line(ln):
                if comp not in companies:
                    companies.append(comp)
    else:
        u_schools, u_companies, u_certs = _disambiguate_unstructured_cv(raw_text)
        schools.extend(u_schools)
        companies.extend(u_companies)
        for uc in u_certs:
            if uc not in certifications:
                certifications.append(uc)

    # Extract bullet lines under Projects / Organizations
    projects: list[str] = []
    for ln in sections["projects"] + sections["leadership_interests"]:
        clean_ln = ln.strip("•-* \t")
        if 4 <= len(clean_ln) <= 130 and not CERTIFICATION_CUES_RE.search(clean_ln):
            head = clean_ln.split(":")[0].strip()
            if 2 <= len(head) <= 45 and not head.lower().startswith(("interests", "skills")):
                if head not in projects:
                    projects.append(head)

    skills = _extract_skills_from_section(sections["skills"], raw_text)
    interests_pool = "\n".join(sections["leadership_interests"]) if sections["leadership_interests"] else raw_text
    interests_cv = _match_terms(interests_pool, INTEREST_PATTERNS)
    links = extract_structured_links(raw_text, extra_urls=extra_urls)

    cities_cv = _match_terms(raw_text, INDIAN_CITIES)
    current_city = answers.get("current_city") or (_normalize_city(cities_cv[0]) if cities_cv else "")
    hometown = answers.get("hometown") or ""
    outside_story = answers.get("outside_work_story") or ""

    source_map: dict[str, str] = {}
    for item in schools + companies + certifications + skills + projects + interests_cv:
        source_map[item] = "From CV"

    extra_interests = _match_terms(outside_story, INTEREST_PATTERNS + SKILL_PATTERNS)
    for item in extra_interests:
        if item not in source_map:
            source_map[item] = "From your answers"

    if answers.get("extra_education"):
        for ed in answers["extra_education"]:
            if ed not in schools:
                schools.append(ed)
                source_map[ed] = "From your answers"

    if answers.get("extra_companies"):
        for comp in answers["extra_companies"]:
            if comp not in companies:
                companies.append(comp)
                source_map[comp] = "From your answers"

    combined_interests = list(dict.fromkeys(interests_cv + extra_interests))
    if outside_story and not combined_interests:
        combined_interests = [s.strip() for s in outside_story.split(",") if len(s.strip()) > 2][:5]
        for item in combined_interests:
            source_map[item] = "From your answers"

    return CandidateFacts(
        name=answers.get("name") or inferred_name,
        email=answers.get("email") or inferred_email,
        current_city=current_city,
        hometown=hometown,
        target_roles=answers.get("target_roles") or [],
        target_stages=answers.get("target_stages") or [],
        education=schools[:6],
        past_companies=companies[:8],
        certifications=certifications[:10],
        skills=skills[:18],
        projects_orgs=projects[:6],
        interests=combined_interests[:10],
        links=links,
        outside_work_story=outside_story,
        source_map=source_map,
    )


def _filter_false_employer_mentions(companies: list[str], raw_text: str) -> list[str]:
    """Post-LLM guard: reject any company name that ONLY appears inside certification/tool lines."""
    lines = [ln.strip() for ln in raw_text.splitlines() if ln.strip()]
    kept: list[str] = []
    for comp in companies:
        pat = re.compile(r"(?<![A-Za-z0-9])" + re.escape(comp) + r"(?![A-Za-z0-9])", re.IGNORECASE)
        matching_lines = [ln for ln in lines if pat.search(ln)]
        if not matching_lines:
            continue
        has_non_cert_line = any(
            not CERTIFICATION_CUES_RE.search(ln) and not NON_EMPLOYER_CUES_RE.search(ln)
            for ln in matching_lines
        )
        if has_non_cert_line:
            kept.append(comp)
    return kept


def _merge_structured_links(
    llm_links: list[CandidateLink],
    base_links: list[CandidateLink],
) -> list[CandidateLink]:
    merged: list[CandidateLink] = []
    seen: set[str] = set()
    for lnk in list(llm_links) + list(base_links):
        normalized = _classify_link(lnk.url, custom_label=lnk.label)
        if not normalized:
            continue
        if lnk.category and lnk.category.strip():
            normalized.category = lnk.category.strip()
        canon = normalized.url.rstrip("/").lower().replace("http://", "https://").replace("://www.", "://")
        if canon not in seen:
            seen.add(canon)
            merged.append(normalized)
    return merged[:12]


def extract_facts_with_provider(
    raw_text: str,
    answers: dict[str, Any] | None = None,
    ai_config: AIConfig | None = None,
    extra_urls: list[str] | None = None,
) -> tuple[CandidateFacts, str | None]:
    """Extract facts using the requested AI provider, falling back cleanly to deterministic parsing."""
    base_facts = extract_facts_deterministic(raw_text, answers, extra_urls=extra_urls)
    if not ai_config or ai_config.provider == "grounded_oss":
        return base_facts, None

    system_prompt = (
        "Extract ONLY factual entities directly present in the candidate's CV text and answers. "
        "STRICT RULE: Certifications, online courses, licenses, and tools (e.g., Google Cloud Certified, "
        "Oracle Certified Java, AWS Certified, Coursera) MUST go into `certifications` or `skills`, NEVER into `past_companies`. "
        "Extract all profile/project/portfolio URLs (including embedded PDF links listed below) into `links` "
        "as objects with `label`, `url`, and `category` (one of: GitHub, LinkedIn, Coding & ML, Writing & Research, Portfolio & Web, Social). "
        "Do NOT invent companies, schools, links, or metrics. Return valid JSON matching CandidateFacts."
    )
    embedded_block = f"\nEMBEDDED PDF/DOCX LINKS:\n" + "\n".join(extra_urls) if extra_urls else ""
    prompt = (
        f"CV TEXT:\n{raw_text[:3500]}{embedded_block}\n\n"
        f"USER ANSWERS:\n{answers or {}}\n\n"
        "Return JSON with keys: name, email, current_city, hometown, education (list of strings), "
        "past_companies (list of strings — actual employers ONLY), certifications (list of strings), "
        "skills (list of strings), projects_orgs (list of strings), interests (list of strings), "
        "links (list of {label, url, category}), target_roles (list of strings)."
    )

    try:
        if ai_config.provider == "ollama":
            parsed, _ = call_ollama_json(prompt, system_prompt, CandidateFacts, ai_config)
        elif ai_config.provider == "gemini":
            parsed, _ = call_gemini_json(prompt, system_prompt, CandidateFacts, ai_config)
        elif ai_config.provider == "hf_local":
            parsed, _ = call_hf_local_json(prompt, system_prompt, CandidateFacts, ai_config)
        else:
            return base_facts, None

        merged = parsed.model_copy()
        merged.name = merged.name or base_facts.name
        merged.email = merged.email or base_facts.email
        merged.current_city = merged.current_city or base_facts.current_city
        merged.outside_work_story = base_facts.outside_work_story or merged.outside_work_story
        merged.past_companies = _filter_false_employer_mentions(merged.past_companies, raw_text)
        if not merged.certifications and base_facts.certifications:
            merged.certifications = base_facts.certifications
        merged.links = _merge_structured_links(merged.links, base_facts.links)
        merged.source_map = {**base_facts.source_map}
        for item in (
            merged.education
            + merged.past_companies
            + merged.certifications
            + merged.skills
            + merged.projects_orgs
            + merged.interests
        ):
            merged.source_map.setdefault(item, "From CV")
        return merged, None
    except ProviderError as exc:
        if ai_config.fallback_to_grounded:
            notice = f"{ai_config.provider} ({exc.error_kind}): {exc.message} Fell back to Grounded OSS extractor."
            return base_facts, notice
        raise
