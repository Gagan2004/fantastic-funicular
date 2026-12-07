"""Automated test suite for Proffer backend, AI providers, verification, and safe test-send."""

from __future__ import annotations

import json
import sys
from pathlib import Path
from unittest.mock import MagicMock, patch

import httpx
import pytest
from fastapi.testclient import TestClient

BACKEND_ROOT = Path(__file__).resolve().parent.parent
PROJECT_ROOT = BACKEND_ROOT.parent
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from app.config import SAMPLE_CV_PDF_PATH, STARTUPS_JSON_PATH
from app.db import init_db, list_founders_with_startups
from app.main import app
from app.models import AIConfig, CandidateFacts
from app.services.cv_parser import extract_facts_deterministic, extract_text_from_upload
from app.services.email_generator import generate_personalized_email, synthesize_grounded_email
from app.services.email_verifier import generate_candidate_emails, infer_mail_provider
from app.services.llm_provider import RATE_LIMITER, extract_json_object
from app.services.mailer import _assert_safe_recipient
from app.services.matcher import score_and_rank_founders


@pytest.fixture(autouse=True)
def isolated_storage(tmp_path, monkeypatch):
    for env_var in ("DATABASE_URL", "POSTGRES_URL", "POSTGRES_PRISMA_URL", "SUPABASE_DB_URL"):
        monkeypatch.delenv(env_var, raising=False)
    test_db = tmp_path / "test_proffer.db"
    test_outbox = tmp_path / "outbox"
    test_uploads = tmp_path / "uploads"
    monkeypatch.setattr("app.config.DB_PATH", test_db)
    monkeypatch.setattr("app.db.DB_PATH", test_db)
    monkeypatch.setattr("app.main.OUTBOX_DIR", test_outbox)
    monkeypatch.setattr("app.services.mailer.OUTBOX_DIR", test_outbox)
    monkeypatch.setattr("app.main.UPLOADS_DIR", test_uploads)
    RATE_LIMITER._cooldown_until.clear()
    init_db(test_db, STARTUPS_JSON_PATH)
    yield


def test_sample_cv_pdf_extraction():
    assert SAMPLE_CV_PDF_PATH.exists()
    raw = extract_text_from_upload("sample_cv.pdf", SAMPLE_CV_PDF_PATH.read_bytes())
    assert "Aarav Mehta" in raw
    assert "IIT Bombay" in raw

    facts = extract_facts_deterministic(
        raw,
        answers={"outside_work_story": "Running half-marathons and building open-source AI agents"},
    )
    assert "IIT Bombay" in facts.education
    assert "Razorpay" in facts.past_companies
    assert any(s.lower() == "python" for s in facts.skills)
    assert facts.current_city == "Bengaluru"


def test_hybrid_matcher_ranks_shared_alumni_and_company_high():
    founders = list_founders_with_startups()
    assert len(founders) >= 80

    # Pick a real harvested founder that has an extracted school or past company
    target_founder = next(
        (f for f in founders if f.get("education") or f.get("past_companies")),
        founders[0],
    )
    target_school = target_founder["education"][0]["school"] if target_founder.get("education") else "IIIT Hyderabad"
    target_comp = (
        target_founder["past_companies"][0]["company"] if target_founder.get("past_companies") else "Razorpay"
    )

    facts = CandidateFacts(
        name="Aarav Mehta",
        current_city=target_founder["startup"]["hq_city"],
        education=[target_school],
        past_companies=[target_comp],
        skills=list(target_founder.get("skills") or ["Python", "AI"]),
        interests=["Open Source"],
        target_stages=[target_founder["startup"]["stage"]],
    )
    ranked, engine = score_and_rank_founders(facts, founders)
    assert len(ranked) == len(founders)
    assert engine in {"onnx_minilm_l6_v2", "tfidf_fallback"}

    top_ids = [r["founder"]["id"] for r in ranked[:10]]
    assert target_founder["id"] in top_ids
    matched = next(r for r in ranked if r["founder"]["id"] == target_founder["id"])
    assert matched["score"] >= 45
    assert len(matched["shared_facts"]) >= 1


def test_grounded_email_generator_has_no_placeholders():
    founders = list_founders_with_startups()
    facts = CandidateFacts(
        name="Aarav Mehta",
        current_city="Bengaluru",
        education=["IIT Bombay"],
        past_companies=["Razorpay"],
        skills=["Python", "Go", "UPI"],
        projects_orgs=["IndicAgent"],
        interests=["Open Source"],
    )
    ranked, _ = score_and_rank_founders(facts, founders)
    draft = synthesize_grounded_email(facts, ranked[0], tone="concise_direct")
    assert "[" not in draft["body"]
    assert len(draft["body"].split()) < 160
    assert draft["provider_used"] == "grounded_oss"
    assert len(draft["provenance"]) >= 1


def test_extract_json_object_repairs_fences_and_rejects_bad_json():
    clean = extract_json_object('Here is the JSON:\n```json\n{"subject": "Hello", "body": "World"}\n```')
    assert clean["subject"] == "Hello"

    with pytest.raises(Exception):
        extract_json_object("not json at all")


def test_ollama_no_response_falls_back_gracefully():
    founders = list_founders_with_startups()
    facts = CandidateFacts(name="Aarav Mehta", education=["IIT Bombay"], skills=["Python"])
    ranked, _ = score_and_rank_founders(facts, founders[:5])

    cfg = AIConfig(provider="ollama", ollama_url="http://127.0.0.1:59999", fallback_to_grounded=True)
    with patch("app.services.llm_provider.httpx.Client") as mock_client:
        mock_client.return_value.__enter__.return_value.post.side_effect = httpx.ConnectError("Connection refused")
        draft = generate_personalized_email(facts, ranked[0], "concise_direct", cfg)

    assert draft["used_fallback"] is True
    assert draft["error_kind"] == "no_response"
    assert draft["provider_used"] == "grounded_oss"
    assert "no_response" in (draft["ai_notice"] or "")


def test_gemini_rate_limit_and_bad_response_handling():
    founders = list_founders_with_startups()
    facts = CandidateFacts(name="Aarav Mehta", education=["IIT Bombay"], skills=["Python"])
    ranked, _ = score_and_rank_founders(facts, founders[:5])

    # 1. Simulate HTTP 429 rate limit with Retry-After > 4s -> triggers cooldown + fallback
    mock_429 = MagicMock()
    mock_429.status_code = 429
    mock_429.headers = {"retry-after": "20"}

    cfg = AIConfig(provider="gemini", gemini_api_key="dummy-test-key", fallback_to_grounded=True)
    with patch("app.services.llm_provider.httpx.Client") as mock_client:
        mock_client.return_value.__enter__.return_value.post.return_value = mock_429
        draft = generate_personalized_email(facts, ranked[0], "concise_direct", cfg)

    assert draft["used_fallback"] is True
    assert draft["error_kind"] == "rate_limited"
    assert draft["provider_used"] == "grounded_oss"

    # 2. Clear cooldown, simulate bad LLM output containing unfilled placeholder [Your Name]
    RATE_LIMITER._cooldown_until.clear()
    mock_200_bad = MagicMock()
    mock_200_bad.status_code = 200
    mock_200_bad.headers = {}
    mock_200_bad.json.return_value = {
        "candidates": [
            {
                "content": {
                    "parts": [
                        {
                            "text": json.dumps(
                                {
                                    "subject": "Hi [Founder]",
                                    "body": "Hello [Founder], my name is [Your Name] and I want a job at your company. " * 3,
                                }
                            )
                        }
                    ]
                }
            }
        ]
    }
    with patch("app.services.llm_provider.httpx.Client") as mock_client:
        mock_client.return_value.__enter__.return_value.post.return_value = mock_200_bad
        draft2 = generate_personalized_email(facts, ranked[0], "concise_direct", cfg)

    assert draft2["used_fallback"] is True
    assert draft2["error_kind"] == "bad_response"


def test_gemini_success_path():
    founders = list_founders_with_startups()
    facts = CandidateFacts(name="Aarav Mehta", education=["IIT Bombay"], skills=["Python"])
    ranked, _ = score_and_rank_founders(facts, founders[:5])

    cfg = AIConfig(provider="gemini", gemini_api_key="dummy-test-key", fallback_to_grounded=True)
    mock_200_ok = MagicMock()
    mock_200_ok.status_code = 200
    mock_200_ok.headers = {}
    good_body = (
        "Hi there, I noticed we share an IIT Bombay background and deep interest in Python systems. "
        "At Razorpay I worked on high-throughput UPI routing and would love a quick 15-minute chat "
        "about what your team is building next in Bengaluru. Best, Aarav"
    )
    mock_200_ok.json.return_value = {
        "candidates": [
            {
                "content": {
                    "parts": [
                        {
                            "text": json.dumps(
                                {
                                    "subject": "IIT Bombay + Python | Quick hello from Aarav",
                                    "body": good_body,
                                }
                            )
                        }
                    ]
                }
            }
        ]
    }
    with patch("app.services.llm_provider.httpx.Client") as mock_client:
        mock_client.return_value.__enter__.return_value.post.return_value = mock_200_ok
        draft = generate_personalized_email(facts, ranked[0], "concise_direct", cfg)

    assert draft["used_fallback"] is False
    assert draft["provider_used"] == "gemini"
    assert "IIT Bombay" in draft["subject"]


def test_email_patterns_and_safe_recipient_guardrail():
    cands = generate_candidate_emails("Soham Ganatra", "composio.dev", "first")
    assert cands[0]["email"] == "soham@composio.dev"
    assert cands[1]["email"] == "soham.ganatra@composio.dev"
    assert infer_mail_provider(["aspmx.l.google.com"]) == "Google Workspace"

    with pytest.raises(ValueError, match="Safety guardrail"):
        _assert_safe_recipient("soham@composio.dev", "soham@composio.dev", "composio.dev")


def test_end_to_end_api_flow():
    with TestClient(app) as client:
        h = client.get("/api/health")
        assert h.status_code == 200
        assert h.json()["safe_test_mode"] is True

        p = client.post("/api/profile/parse-cv", data={"use_sample": "true"})
        assert p.status_code == 200
        profile = p.json()
        pid = profile["id"]
        assert "IIT Bombay" in profile["facts"]["education"]

        m = client.get(f"/api/matches?profile_id={pid}")
        assert m.status_code == 200
        matches = m.json()["matches"]
        assert len(matches) >= 50
        top_fid = matches[0]["founder"]["id"]

        gen = client.post(
            "/api/emails/generate",
            json={
                "profile_id": pid,
                "founder_ids": [top_fid],
                "tone": "concise_direct",
                "ai_config": {"provider": "grounded_oss"},
            },
        )
        assert gen.status_code == 200
        draft = gen.json()["drafts"][0]

        sent = client.post(
            "/api/emails/send-test",
            json={
                "profile_id": pid,
                "founder_id": top_fid,
                "subject": draft["subject"],
                "body": draft["body"],
                "attach_cv": True,
                "delivery_mode": "local_outbox",
            },
        )
        assert sent.status_code == 200
        oid = sent.json()["outreach_id"]

        eml = client.get(f"/api/outreach/{oid}/eml")
        assert eml.status_code == 200
        assert b"X-Proffer-Safe-Test-Mode: true" in eml.content

        upd = client.patch(f"/api/outreach/{oid}", json={"status": "replied", "notes": "Scheduled call"})
        assert upd.status_code == 200

        lst = client.get(f"/api/outreach?profile_id={pid}")
        assert lst.status_code == 200
        assert lst.json()["items"][0]["status"] == "replied"


def test_harvester_robots_guard_and_domain_helpers():
    from urllib.robotparser import RobotFileParser
    from scripts.harvest_startups import RobotsGuard, normalize_domain, USER_AGENT

    lines = ["User-agent: *", "Disallow: /companies?*", "Allow: /"]
    rp = RobotFileParser()
    rp.parse(lines)
    guard = RobotsGuard()
    guard._cache["https://www.ycombinator.com"] = (rp, guard._extract_wildcard_rules(lines))

    dummy_client = MagicMock()
    assert guard.can_fetch("https://www.ycombinator.com/companies?regions=India", dummy_client) is False
    assert guard.can_fetch("https://www.ycombinator.com/companies/razorpay", dummy_client) is True
    assert normalize_domain("https://www.adalat.ai/about") == "adalat.ai"
    assert normalize_domain("https://linkedin.com/in/someone") == ""
    assert USER_AGENT.startswith("ProfferStartupResearchBot/")


def test_certifications_not_misclassified_as_past_companies():
    cv_text = """
    Riya Sharma
    Bengaluru, India | riya@example.com

    EDUCATION
    National Institute of Engineering, Mysuru — B.E. Computer Science (2019 - 2023)

    EXPERIENCE
    Razorpay — Software Engineer (Jul 2023 - Present)
    • Built payment reconciliation APIs in Go and Python.
    KiteOps — Backend Intern (Jan 2023 - Jun 2023)
    • Built microservice telemetry pipelines.
    Software Engineer — Nimbus AI (2022)

    CERTIFICATIONS
    • Google Cloud Certified Associate Cloud Engineer
    • Oracle Certified Associate, Java SE 8 Programmer
    • Microsoft Azure Fundamentals (AZ-900)

    PROJECTS
    • ShopLite: Built a Flipkart clone using React and PostgreSQL

    SKILLS
    Python, Go, Spring Boot, PostgreSQL, Docker
    """
    facts = extract_facts_deterministic(cv_text)
    assert "Razorpay" in facts.past_companies
    assert "KiteOps" in facts.past_companies
    assert "Nimbus AI" in facts.past_companies
    for false_comp in ("Google", "Oracle", "Microsoft", "Flipkart"):
        assert false_comp not in facts.past_companies

    assert any("Google Cloud Certified" in c for c in facts.certifications)
    assert any("Oracle Certified" in c for c in facts.certifications)
    assert "National Institute of Engineering" in facts.education
    assert "Spring Boot" in facts.skills


def test_unstructured_cv_contextual_disambiguation():
    raw = (
        "Rohan Verma\n"
        "Completed an Oracle Certified Java SE course and Google Data Analytics certificate on Coursera. "
        "Later worked as a Backend Engineer at Flipkart in Bengaluru."
    )
    facts = extract_facts_deterministic(raw)
    assert "Flipkart" in facts.past_companies
    assert "Oracle" not in facts.past_companies
    assert "Google" not in facts.past_companies
    assert len(facts.certifications) >= 1


def test_llm_post_guard_filters_cert_only_company_hallucination():
    from app.services.cv_parser import _filter_false_employer_mentions

    cv_text = "EXPERIENCE\nSwiggy — Backend Engineer\nCERTIFICATIONS\nGoogle Cloud Certified\nOracle Certified Java"
    filtered = _filter_false_employer_mentions(["Swiggy", "Google", "Oracle"], cv_text)
    assert filtered == ["Swiggy"]


def test_gemini_api_key_env_fallback(monkeypatch):
    from app.config import get_gemini_api_key
    from app.services.llm_provider import test_ai_provider

    monkeypatch.setenv("GEMINI_API_KEY", "env-test-key-123")
    assert get_gemini_api_key() == "env-test-key-123"

    with patch("app.services.llm_provider.httpx.Client") as mock_client:
        mock_ok = MagicMock()
        mock_ok.status_code = 200
        mock_ok.headers = {}
        mock_ok.json.return_value = {"candidates": [{"content": {"parts": [{"text": '{"ok": true}'}]}}]}
        mock_client.return_value.__enter__.return_value.post.return_value = mock_ok

        res = test_ai_provider(AIConfig(provider="gemini", gemini_api_key=""))
        assert res.ok is True


def test_structured_link_extraction_from_text_and_pdf_annotations():
    import io
    from reportlab.pdfgen import canvas
    from app.services.cv_parser import extract_text_and_links_from_upload

    buf = io.BytesIO()
    c = canvas.Canvas(buf)
    c.drawString(50, 750, "Aarav Mehta")
    c.drawString(50, 730, "github.com/aaravmehta | linkedin.com/in/aarav-mehta | https://aarav.dev")
    c.drawString(50, 710, "HuggingFace Profile")
    c.linkURL("https://huggingface.co/aaravmehta", (50, 705, 160, 720), relative=0)
    c.save()

    raw_text, embedded_urls = extract_text_and_links_from_upload("cv.pdf", buf.getvalue())
    assert "https://huggingface.co/aaravmehta" in embedded_urls

    facts = extract_facts_deterministic(raw_text, extra_urls=embedded_urls)
    cats = {lnk.category: lnk for lnk in facts.links}
    assert "GitHub" in cats
    assert "LinkedIn" in cats
    assert "Portfolio & Web" in cats
    assert "Coding & ML" in cats
    assert cats["Coding & ML"].url == "https://huggingface.co/aaravmehta"


def test_gemini_extracts_and_merges_structured_links():
    from app.services.cv_parser import extract_facts_with_provider

    cfg = AIConfig(provider="gemini", gemini_api_key="dummy-key", fallback_to_grounded=True)
    mock_ok = MagicMock()
    mock_ok.status_code = 200
    mock_ok.headers = {}
    mock_ok.json.return_value = {
        "candidates": [
            {
                "content": {
                    "parts": [
                        {
                            "text": json.dumps(
                                {
                                    "name": "Aarav Mehta",
                                    "education": ["IIT Bombay"],
                                    "past_companies": ["Razorpay"],
                                    "certifications": [],
                                    "skills": ["Python"],
                                    "projects_orgs": ["IndicAgent"],
                                    "interests": ["Open Source"],
                                    "links": [
                                        {
                                            "label": "Personal Site",
                                            "url": "https://aarav.dev",
                                            "category": "Portfolio & Web",
                                        }
                                    ],
                                }
                            )
                        }
                    ]
                }
            }
        ]
    }
    with patch("app.services.llm_provider.httpx.Client") as mock_client:
        mock_client.return_value.__enter__.return_value.post.return_value = mock_ok
        facts, notice = extract_facts_with_provider(
            "Aarav Mehta\ngithub.com/aaravmehta",
            ai_config=cfg,
            extra_urls=["https://linkedin.com/in/aaravmehta"],
        )

    assert notice is None
    urls = {l.url for l in facts.links}
    assert "https://aarav.dev" in urls
    assert "https://github.com/aaravmehta" in urls
    assert "https://linkedin.com/in/aaravmehta" in urls


def test_numpy_tfidf_cosine_fallback():
    from app.services.matcher import compute_tfidf_cosine_numpy

    sims = compute_tfidf_cosine_numpy(
        "Python Go distributed systems payments UPI Bengaluru",
        [
            "Building high-throughput UPI payments infrastructure in Go and Python",
            "Organic farm-to-table skincare D2C retail brand",
        ],
    )
    assert len(sims) == 2
    assert sims[0] > sims[1]


def test_stateless_db_cv_and_eml_persistence(tmp_path):
    import shutil

    with TestClient(app) as client:
        p = client.post("/api/profile/parse-cv", data={"use_sample": "true"})
        assert p.status_code == 200
        pid = p.json()["id"]

        m = client.get(f"/api/matches?profile_id={pid}").json()
        fid = m["matches"][0]["founder"]["id"]

        # Wipe local uploads/ directory to simulate stateless serverless restart
        shutil.rmtree(tmp_path / "uploads", ignore_errors=True)

        sent = client.post(
            "/api/emails/send-test",
            json={
                "profile_id": pid,
                "founder_id": fid,
                "subject": "Stateless DB CV & EML check",
                "body": "Testing database binary persistence for CV attachment and EML download.",
                "attach_cv": True,
                "delivery_mode": "local_outbox",
            },
        )
        assert sent.status_code == 200
        oid = sent.json()["outreach_id"]

        # Wipe local outbox/ directory to verify .eml streams from DB BLOB/BYTEA
        shutil.rmtree(tmp_path / "outbox", ignore_errors=True)
        eml = client.get(f"/api/outreach/{oid}/eml")
        assert eml.status_code == 200
        assert b"Stateless DB CV & EML check" in eml.content
        assert b"sample_cv.pdf" in eml.content


def test_postgres_sql_adapter_translation():
    from app.db import DbConn, _ddl_statements, adapt_sql

    assert adapt_sql("SELECT * FROM founders WHERE id = ?", True) == "SELECT * FROM founders WHERE id = %s"
    ddl = "\n".join(_ddl_statements(True))
    assert "SERIAL PRIMARY KEY" in ddl
    assert "BYTEA" in ddl

    mock_cur = MagicMock()
    mock_cur.fetchone.return_value = {"id": 42}
    mock_raw = MagicMock()
    mock_raw.cursor.return_value = mock_cur

    pg = DbConn(mock_raw, is_postgres=True)
    new_id = pg.insert_returning_id("INSERT INTO user_profiles (name) VALUES (?)", ("Aarav",))
    assert new_id == 42
    mock_cur.execute.assert_called_once_with(
        "INSERT INTO user_profiles (name) VALUES (%s) RETURNING id",
        ("Aarav",),
    )
