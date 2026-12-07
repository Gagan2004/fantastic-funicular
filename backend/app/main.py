"""FastAPI application entrypoint and REST API routes for Proffer."""

from __future__ import annotations

import json
import time
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from fastapi import FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles

from app.config import (
    OUTBOX_DIR,
    SAFE_TEST_MODE,
    SAMPLE_CV_PDF_PATH,
    SAMPLE_CV_TXT_PATH,
    UPLOADS_DIR,
    get_cors_origins,
    get_database_url,
)
from app.db import (
    from_binary,
    get_conn,
    get_founder_with_startup,
    init_db,
    list_founders_with_startups,
    list_startups,
    utc_now_iso,
)
from app.models import (
    AIConfig,
    AIStatusResponse,
    AITestRequest,
    CandidateFacts,
    EmailGenerateRequest,
    OutreachUpdateRequest,
    ProfileResponse,
    ProfileSaveRequest,
    SendTestEmailRequest,
)
from app.services.cv_parser import (
    extract_facts_with_provider,
    extract_text_and_links_from_upload,
)
from app.services.email_generator import generate_personalized_email
from app.services.email_verifier import verify_founder_live
from app.services.llm_provider import ProviderError, test_ai_provider
from app.services.mailer import send_test_email
from app.services.matcher import score_and_rank_founders


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    yield


app = FastAPI(
    title="Proffer — Indian Startup Cold-Emailing API",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=get_cors_origins(),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _row_to_profile(row: Any, ai_notice: str | None = None) -> ProfileResponse:
    return ProfileResponse(
        id=row["id"],
        name=row["name"],
        email=row["email"],
        cv_filename=row["cv_filename"],
        raw_cv_text=row["raw_cv_text"],
        facts=CandidateFacts.model_validate_json(row["facts_json"]),
        updated_at=row["updated_at"],
        ai_notice=ai_notice,
    )


def _save_profile_row(
    name: str,
    email: str,
    cv_filename: str,
    raw_cv_text: str,
    cv_file_path: str,
    facts: CandidateFacts,
    cv_content: bytes | None = None,
) -> ProfileResponse:
    now = utc_now_iso()
    facts_json = facts.model_dump_json()
    with get_conn() as conn:
        pid = conn.insert_returning_id(
            """
            INSERT INTO user_profiles (
                name, email, cv_filename, raw_cv_text, cv_file_path, cv_content, facts_json, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                name or facts.name or "Candidate",
                email or facts.email or "",
                cv_filename,
                raw_cv_text,
                cv_file_path,
                conn.to_binary(cv_content),
                facts_json,
                now,
                now,
            ),
        )
        row = conn.execute("SELECT * FROM user_profiles WHERE id = ?", (pid,)).fetchone()
    return _row_to_profile(row)


@app.get("/api/health")
def health() -> dict[str, Any]:
    return {
        "ok": True,
        "safe_test_mode": SAFE_TEST_MODE,
        "sample_cv_available": SAMPLE_CV_PDF_PATH.exists(),
        "database_backend": "postgres" if get_database_url() else "sqlite",
    }


@app.post("/api/ai/test", response_model=AIStatusResponse)
def ai_test(req: AITestRequest) -> AIStatusResponse:
    return test_ai_provider(req.ai_config)


@app.post("/api/profile/parse-cv", response_model=ProfileResponse)
async def parse_cv_upload(
    file: UploadFile | None = File(default=None),
    use_sample: bool = Form(default=False),
    answers_json: str = Form(default="{}"),
    ai_config_json: str = Form(default="{}"),
) -> ProfileResponse:
    if use_sample:
        if SAMPLE_CV_PDF_PATH.exists():
            filename = SAMPLE_CV_PDF_PATH.name
            content = SAMPLE_CV_PDF_PATH.read_bytes()
        elif SAMPLE_CV_TXT_PATH.exists():
            filename = SAMPLE_CV_TXT_PATH.name
            content = SAMPLE_CV_TXT_PATH.read_bytes()
        else:
            raise HTTPException(status_code=404, detail="Sample CV not found.")
    elif file is not None:
        filename = file.filename or "resume.pdf"
        content = await file.read()
    else:
        raise HTTPException(status_code=400, detail="Provide a CV file or set use_sample=true.")

    raw_text, extra_urls = extract_text_and_links_from_upload(filename, content)
    if not raw_text.strip():
        raise HTTPException(status_code=422, detail="Could not extract readable text from uploaded CV.")

    try:
        answers = json.loads(answers_json) if answers_json else {}
    except ValueError:
        answers = {}

    try:
        ai_cfg = AIConfig.model_validate_json(ai_config_json) if ai_config_json else AIConfig()
    except ValueError:
        ai_cfg = AIConfig()

    saved_path_str = ""
    try:
        UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
        saved_path = UPLOADS_DIR / f"{int(time.time())}_{Path(filename).name}"
        saved_path.write_bytes(content)
        saved_path_str = str(saved_path)
    except OSError:
        saved_path_str = ""

    try:
        facts, ai_notice = extract_facts_with_provider(
            raw_text,
            answers=answers,
            ai_config=ai_cfg,
            extra_urls=extra_urls,
        )
    except ProviderError as exc:
        raise HTTPException(status_code=502, detail=f"{exc.error_kind}: {exc.message}") from exc

    saved = _save_profile_row(
        name=facts.name,
        email=facts.email,
        cv_filename=filename,
        raw_cv_text=raw_text,
        cv_file_path=saved_path_str,
        facts=facts,
        cv_content=content,
    )
    saved.ai_notice = ai_notice
    return saved


@app.post("/api/profile", response_model=ProfileResponse)
def save_profile(req: ProfileSaveRequest) -> ProfileResponse:
    facts = req.facts.model_copy()
    if req.name.strip():
        facts.name = req.name.strip()
    if req.email.strip():
        facts.email = req.email.strip()

    ai_notice: str | None = None
    # Re-parse additional facts from outside_work_story or raw CV if requested with external AI
    if req.raw_cv_text.strip() and not (
        facts.education or facts.past_companies or facts.skills
    ):
        try:
            facts, ai_notice = extract_facts_with_provider(
                req.raw_cv_text,
                answers={
                    "name": facts.name,
                    "email": facts.email,
                    "current_city": facts.current_city,
                    "hometown": facts.hometown,
                    "outside_work_story": facts.outside_work_story,
                    "target_roles": facts.target_roles,
                    "target_stages": facts.target_stages,
                },
                ai_config=req.ai_config,
            )
        except ProviderError as exc:
            raise HTTPException(status_code=502, detail=f"{exc.error_kind}: {exc.message}") from exc

    saved = _save_profile_row(
        name=facts.name,
        email=facts.email,
        cv_filename=req.cv_filename or "manual_profile.txt",
        raw_cv_text=req.raw_cv_text,
        cv_file_path="",
        facts=facts,
    )
    saved.ai_notice = ai_notice
    return saved


@app.get("/api/profile/latest", response_model=ProfileResponse | None)
def get_latest_profile() -> ProfileResponse | None:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM user_profiles ORDER BY id DESC LIMIT 1").fetchone()
    if not row:
        return None
    return _row_to_profile(row)


@app.get("/api/matches")
def get_matches(
    profile_id: int | None = Query(default=None),
    sector: str | None = Query(default=None),
    stage: str | None = Query(default=None),
    city: str | None = Query(default=None),
    q: str | None = Query(default=None),
    min_score: int = Query(default=0),
) -> dict[str, Any]:
    with get_conn() as conn:
        if profile_id is not None:
            row = conn.execute("SELECT * FROM user_profiles WHERE id = ?", (profile_id,)).fetchone()
        else:
            row = conn.execute("SELECT * FROM user_profiles ORDER BY id DESC LIMIT 1").fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="No candidate profile found. Add your background first.")

    facts = CandidateFacts.model_validate_json(row["facts_json"])
    founders = list_founders_with_startups()
    ranked, engine = score_and_rank_founders(facts, founders)

    # Apply filters after ranking so global rank # remains meaningful
    filtered = ranked
    if sector and sector.lower() != "all":
        filtered = [m for m in filtered if sector.lower() in m["founder"]["startup"]["sector"].lower()]
    if stage and stage.lower() != "all":
        filtered = [m for m in filtered if stage.lower() == m["founder"]["startup"]["stage"].lower()]
    if city and city.lower() != "all":
        filtered = [
            m
            for m in filtered
            if city.lower() in m["founder"]["startup"]["hq_city"].lower()
            or city.lower() in m["founder"]["city"].lower()
        ]
    if min_score > 0:
        filtered = [m for m in filtered if m["score"] >= min_score]
    if q and q.strip():
        needle = q.strip().lower()
        filtered = [
            m
            for m in filtered
            if needle in m["founder"]["name"].lower()
            or needle in m["founder"]["startup"]["name"].lower()
            or needle in m["founder"]["startup"]["one_liner"].lower()
            or needle in m["primary_connection"].lower()
            or any(needle in sk.lower() for sk in m["founder"]["skills"])
        ]

    return {
        "profile_id": row["id"],
        "semantic_engine": engine,
        "total_founders": len(ranked),
        "filtered_count": len(filtered),
        "matches": filtered,
    }


@app.get("/api/founders/{founder_id}")
def get_founder_detail(founder_id: str, profile_id: int | None = Query(default=None)) -> dict[str, Any]:
    founder = get_founder_with_startup(founder_id)
    if not founder:
        raise HTTPException(status_code=404, detail="Founder not found.")

    match_info: dict[str, Any] | None = None
    with get_conn() as conn:
        if profile_id is not None:
            row = conn.execute("SELECT * FROM user_profiles WHERE id = ?", (profile_id,)).fetchone()
        else:
            row = conn.execute("SELECT * FROM user_profiles ORDER BY id DESC LIMIT 1").fetchone()
    if row:
        facts = CandidateFacts.model_validate_json(row["facts_json"])
        ranked, _ = score_and_rank_founders(facts, [founder])
        if ranked:
            match_info = ranked[0]

    return {"founder": founder, "match": match_info}


@app.post("/api/founders/{founder_id}/verify-email")
def verify_founder_email_endpoint(founder_id: str, smtp_probe: bool = Query(default=True)) -> dict[str, Any]:
    founder = get_founder_with_startup(founder_id)
    if not founder:
        raise HTTPException(status_code=404, detail="Founder not found.")

    domain = founder["startup"]["domain"]
    res = verify_founder_live(
        founder["name"],
        domain,
        pattern_hint=founder.get("email_pattern", "first"),
        run_smtp_probe=smtp_probe,
    )

    with get_conn() as conn:
        conn.execute(
            """
            UPDATE founders
            SET primary_email = ?, candidate_emails_json = ?,
                email_verification_status = ?, email_confidence = ?
            WHERE id = ?
            """,
            (
                res["primary_email"],
                json.dumps(res["candidate_emails"]),
                res["email_verification_status"],
                res["email_confidence"],
                founder_id,
            ),
        )
        conn.execute(
            "UPDATE startups SET verification_json = ? WHERE id = ?",
            (json.dumps(res["verification"]), founder["startup_id"]),
        )

    return res


@app.post("/api/emails/generate")
def generate_emails(req: EmailGenerateRequest) -> dict[str, Any]:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM user_profiles WHERE id = ?", (req.profile_id,)).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Candidate profile not found.")
    facts = CandidateFacts.model_validate_json(row["facts_json"])

    all_founders = list_founders_with_startups()
    target_founders = [f for f in all_founders if f["id"] in req.founder_ids]
    if not target_founders:
        raise HTTPException(status_code=400, detail="No valid founder_ids supplied.")

    ranked, _ = score_and_rank_founders(facts, target_founders)
    rank_map = {item["founder"]["id"]: item for item in ranked}

    drafts: list[dict[str, Any]] = []
    notices: list[str] = []
    for fid in req.founder_ids:
        item = rank_map.get(fid)
        if not item:
            continue
        try:
            draft = generate_personalized_email(facts, item, tone=req.tone, ai_config=req.ai_config)
        except ProviderError as exc:
            raise HTTPException(status_code=502, detail=f"{exc.error_kind}: {exc.message}") from exc

        if draft.get("ai_notice") and draft["ai_notice"] not in notices:
            notices.append(draft["ai_notice"])

        drafts.append(
            {
                "founder_id": fid,
                "founder": item["founder"],
                "match": {
                    "score": item["score"],
                    "primary_connection": item["primary_connection"],
                    "shared_facts": item["shared_facts"],
                    "reason_summary": item["reason_summary"],
                },
                **draft,
            }
        )

    return {"drafts": drafts, "notices": notices}


@app.post("/api/emails/send-test")
def send_test_email_endpoint(req: SendTestEmailRequest) -> dict[str, Any]:
    with get_conn() as conn:
        p_row = conn.execute("SELECT * FROM user_profiles WHERE id = ?", (req.profile_id,)).fetchone()
    if not p_row:
        raise HTTPException(status_code=404, detail="Candidate profile not found.")

    founder = get_founder_with_startup(req.founder_id)
    if not founder:
        raise HTTPException(status_code=404, detail="Founder not found.")

    cv_bytes_db = from_binary(p_row.get("cv_content") if isinstance(p_row, dict) else p_row["cv_content"])

    try:
        delivery = send_test_email(
            delivery_mode=req.delivery_mode,
            sender_name=p_row["name"],
            sender_email=p_row["email"],
            founder=founder,
            subject=req.subject,
            body=req.body,
            attach_cv=req.attach_cv,
            cv_file_path=p_row["cv_file_path"],
            cv_filename=p_row["cv_filename"],
            test_recipient_email=req.test_recipient_email,
            smtp_host=req.smtp_host,
            smtp_port=req.smtp_port,
            smtp_username=req.smtp_username,
            smtp_password=req.smtp_password,
            cv_bytes_override=cv_bytes_db,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Test email delivery failed: {exc}") from exc

    eml_bytes = delivery.pop("eml_bytes", None)
    now = utc_now_iso()
    with get_conn() as conn:
        outreach_id = conn.insert_returning_id(
            """
            INSERT INTO outreach (
                profile_id, founder_id, startup_id, subject, body, attach_cv,
                status, delivery_mode, delivery_info_json, eml_content, notes, sent_at, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, 'sent_test', ?, ?, ?, '', ?, ?, ?)
            """,
            (
                req.profile_id,
                founder["id"],
                founder["startup_id"],
                req.subject,
                req.body,
                1 if req.attach_cv else 0,
                req.delivery_mode,
                json.dumps(delivery),
                conn.to_binary(eml_bytes),
                now,
                now,
                now,
            ),
        )

    return {"outreach_id": outreach_id, "status": "sent_test", "delivery": delivery}


@app.get("/api/outreach")
def list_outreach(profile_id: int | None = Query(default=None)) -> dict[str, Any]:
    with get_conn() as conn:
        if profile_id is not None:
            rows = conn.execute(
                """
                SELECT o.*, f.name AS founder_name, f.role AS founder_role, f.primary_email,
                       s.name AS startup_name, s.hq_city, s.stage, s.sector
                FROM outreach o
                JOIN founders f ON o.founder_id = f.id
                JOIN startups s ON o.startup_id = s.id
                WHERE o.profile_id = ?
                ORDER BY o.updated_at DESC
                """,
                (profile_id,),
            ).fetchall()
        else:
            rows = conn.execute(
                """
                SELECT o.*, f.name AS founder_name, f.role AS founder_role, f.primary_email,
                       s.name AS startup_name, s.hq_city, s.stage, s.sector
                FROM outreach o
                JOIN founders f ON o.founder_id = f.id
                JOIN startups s ON o.startup_id = s.id
                ORDER BY o.updated_at DESC
                """
            ).fetchall()

    items = []
    for r in rows:
        items.append(
            {
                "id": r["id"],
                "profile_id": r["profile_id"],
                "founder_id": r["founder_id"],
                "startup_id": r["startup_id"],
                "founder_name": r["founder_name"],
                "founder_role": r["founder_role"],
                "primary_email": r["primary_email"],
                "startup_name": r["startup_name"],
                "hq_city": r["hq_city"],
                "stage": r["stage"],
                "sector": r["sector"],
                "subject": r["subject"],
                "body": r["body"],
                "attach_cv": bool(r["attach_cv"]),
                "status": r["status"],
                "delivery_mode": r["delivery_mode"],
                "delivery_info": json.loads(r["delivery_info_json"] or "{}"),
                "notes": r["notes"],
                "sent_at": r["sent_at"],
                "created_at": r["created_at"],
                "updated_at": r["updated_at"],
            }
        )
    return {"items": items}


@app.patch("/api/outreach/{outreach_id}")
def update_outreach(outreach_id: int, req: OutreachUpdateRequest) -> dict[str, Any]:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM outreach WHERE id = ?", (outreach_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Outreach record not found.")

        status = req.status if req.status is not None else row["status"]
        notes = req.notes if req.notes is not None else row["notes"]
        subject = req.subject if req.subject is not None else row["subject"]
        body = req.body if req.body is not None else row["body"]
        now = utc_now_iso()

        conn.execute(
            """
            UPDATE outreach
            SET status = ?, notes = ?, subject = ?, body = ?, updated_at = ?
            WHERE id = ?
            """,
            (status, notes, subject, body, now, outreach_id),
        )
    return {"ok": True, "id": outreach_id, "status": status, "notes": notes, "updated_at": now}


@app.get("/api/outreach/{outreach_id}/eml")
def download_outreach_eml(outreach_id: int):
    with get_conn() as conn:
        row = conn.execute("SELECT eml_content, delivery_info_json FROM outreach WHERE id = ?", (outreach_id,)).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Outreach record not found.")
    info = json.loads(row["delivery_info_json"] or "{}")
    fname = Path(info.get("eml_filename") or f"outreach_{outreach_id}.eml").name
    eml_bytes = from_binary(row["eml_content"])
    if eml_bytes:
        return Response(
            content=eml_bytes,
            media_type="message/rfc822",
            headers={"Content-Disposition": f'attachment; filename="{fname}"'},
        )
    path = OUTBOX_DIR / fname
    if not path.exists():
        raise HTTPException(status_code=404, detail="Archived .eml file missing.")
    return FileResponse(path, media_type="message/rfc822", filename=path.name)


@app.get("/api/startups")
def get_startups() -> dict[str, Any]:
    items = list_startups()
    return {"count": len(items), "startups": items}


@app.get("/api/stats")
def get_stats() -> dict[str, Any]:
    startups = list_startups()
    founders = list_founders_with_startups()
    mx_ok = sum(1 for s in startups if s["verification"].get("has_mx"))
    spf_ok = sum(1 for s in startups if s["verification"].get("has_spf"))
    dmarc_ok = sum(1 for s in startups if s["verification"].get("has_dmarc"))
    providers: dict[str, int] = {}
    sectors: dict[str, int] = {}
    cities: dict[str, int] = {}
    for s in startups:
        p = s["verification"].get("mail_provider", "Unknown")
        providers[p] = providers.get(p, 0) + 1
        sectors[s["sector"]] = sectors.get(s["sector"], 0) + 1
        cities[s["hq_city"]] = cities.get(s["hq_city"], 0) + 1

    return {
        "total_startups": len(startups),
        "total_founders": len(founders),
        "mx_verified_startups": mx_ok,
        "spf_verified_startups": spf_ok,
        "dmarc_verified_startups": dmarc_ok,
        "mail_providers": providers,
        "sectors": sectors,
        "cities": cities,
        "cost_per_1000_founders": {
            "open_source_diy_usd": 0.0,
            "hybrid_diy_plus_vps_smtp_usd": 1.25,
            "commercial_saas_benchmark_usd": 49.0,
            "notes": "Self-hosted pattern generation + dnspython MX/SPF/DMARC costs ~$0 locally or ~$1.25 per 1,000 founders using a $5/mo unblocked port-25 VPS + free public/YC/company sources.",
        },
    }


_FRONTEND_DIST = Path(__file__).resolve().parent.parent.parent / "frontend" / "dist"
if _FRONTEND_DIST.exists() and (_FRONTEND_DIST / "index.html").exists():
    app.mount("/", StaticFiles(directory=str(_FRONTEND_DIST), html=True), name="frontend")
