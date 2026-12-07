"""Dual SQLite (local dev/tests) + Supabase Postgres persistence layer for Proffer."""

from __future__ import annotations

import json
import os
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterator

from app.config import DB_PATH, STARTUPS_JSON_PATH, get_database_url


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def ensure_db_parent(db_path: Path | None = None) -> None:
    target = db_path or DB_PATH
    target.parent.mkdir(parents=True, exist_ok=True)


def adapt_sql(sql: str, is_postgres: bool) -> str:
    """Translate SQLite `?` placeholders to psycopg2 `%s` placeholders when targeting Postgres."""
    if not is_postgres:
        return sql
    return sql.replace("?", "%s")


def from_binary(val: Any) -> bytes | None:
    if val is None:
        return None
    if isinstance(val, (bytes, bytearray)):
        return bytes(val)
    if isinstance(val, memoryview):
        return val.tobytes()
    return bytes(val)


class DbConn:
    """Thin unified connection wrapper over sqlite3 and psycopg2 (Supabase Postgres)."""

    def __init__(self, raw_conn: Any, is_postgres: bool) -> None:
        self._conn = raw_conn
        self.is_postgres = is_postgres

    def execute(self, sql: str, params: tuple[Any, ...] | list[Any] = ()) -> Any:
        q = adapt_sql(sql, self.is_postgres)
        if self.is_postgres:
            cur = self._conn.cursor()
            cur.execute(q, tuple(params))
            return cur
        return self._conn.execute(q, params)

    def insert_returning_id(self, sql: str, params: tuple[Any, ...] | list[Any] = ()) -> int:
        if self.is_postgres:
            q = adapt_sql(sql.rstrip().rstrip(";"), True) + " RETURNING id"
            cur = self._conn.cursor()
            cur.execute(q, tuple(params))
            row = cur.fetchone()
            return int(row["id"])
        cur = self._conn.execute(sql, params)
        return int(cur.lastrowid)

    def to_binary(self, data: bytes | None) -> Any:
        if data is None:
            return None
        if self.is_postgres:
            import psycopg2

            return psycopg2.Binary(data)
        return data


@contextmanager
def get_conn(db_path: Path | None = None) -> Iterator[DbConn]:
    db_url = get_database_url() if db_path is None else ""
    if db_url:
        import psycopg2
        from psycopg2.extras import RealDictCursor

        raw_conn = psycopg2.connect(db_url, cursor_factory=RealDictCursor, connect_timeout=8)
        wrapped = DbConn(raw_conn, is_postgres=True)
        try:
            yield wrapped
            raw_conn.commit()
        except Exception:
            raw_conn.rollback()
            raise
        finally:
            raw_conn.close()
    else:
        target = db_path or DB_PATH
        ensure_db_parent(target)
        raw_conn = sqlite3.connect(str(target), check_same_thread=False)
        raw_conn.row_factory = sqlite3.Row
        wrapped = DbConn(raw_conn, is_postgres=False)
        try:
            yield wrapped
            raw_conn.commit()
        except Exception:
            raw_conn.rollback()
            raise
        finally:
            raw_conn.close()


def _ddl_statements(is_postgres: bool) -> list[str]:
    pk_auto = "SERIAL PRIMARY KEY" if is_postgres else "INTEGER PRIMARY KEY AUTOINCREMENT"
    blob_t = "BYTEA" if is_postgres else "BLOB"
    float_t = "DOUBLE PRECISION" if is_postgres else "REAL"
    return [
        f"""
        CREATE TABLE IF NOT EXISTS startups (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            domain TEXT NOT NULL,
            website TEXT NOT NULL,
            hq_city TEXT NOT NULL,
            stage TEXT NOT NULL,
            sector TEXT NOT NULL,
            founded_year INTEGER,
            one_liner TEXT NOT NULL,
            thesis_tags_json TEXT NOT NULL,
            hiring_focus_json TEXT NOT NULL,
            source_notes TEXT NOT NULL,
            source_type TEXT NOT NULL DEFAULT 'live_harvested',
            source_urls_json TEXT NOT NULL DEFAULT '[]',
            harvested_at TEXT NOT NULL DEFAULT '',
            verification_json TEXT NOT NULL,
            web_enrichment_json TEXT NOT NULL
        )
        """,
        f"""
        CREATE TABLE IF NOT EXISTS founders (
            id TEXT PRIMARY KEY,
            startup_id TEXT NOT NULL REFERENCES startups(id) ON DELETE CASCADE,
            name TEXT NOT NULL,
            role TEXT NOT NULL,
            city TEXT NOT NULL,
            bio TEXT NOT NULL,
            education_json TEXT NOT NULL,
            past_companies_json TEXT NOT NULL,
            skills_json TEXT NOT NULL,
            interests_json TEXT NOT NULL,
            email_pattern TEXT NOT NULL,
            primary_email TEXT NOT NULL,
            candidate_emails_json TEXT NOT NULL,
            email_verification_status TEXT NOT NULL,
            email_confidence {float_t} NOT NULL
        )
        """,
        f"""
        CREATE TABLE IF NOT EXISTS user_profiles (
            id {pk_auto},
            name TEXT NOT NULL,
            email TEXT NOT NULL,
            cv_filename TEXT NOT NULL,
            raw_cv_text TEXT NOT NULL,
            cv_file_path TEXT NOT NULL DEFAULT '',
            cv_content {blob_t},
            facts_json TEXT NOT NULL,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )
        """,
        f"""
        CREATE TABLE IF NOT EXISTS outreach (
            id {pk_auto},
            profile_id INTEGER NOT NULL REFERENCES user_profiles(id),
            founder_id TEXT NOT NULL REFERENCES founders(id),
            startup_id TEXT NOT NULL,
            subject TEXT NOT NULL,
            body TEXT NOT NULL,
            attach_cv INTEGER NOT NULL DEFAULT 1,
            status TEXT NOT NULL DEFAULT 'drafted',
            delivery_mode TEXT NOT NULL DEFAULT 'local_outbox',
            delivery_info_json TEXT NOT NULL DEFAULT '{{}}',
            eml_content {blob_t},
            notes TEXT NOT NULL DEFAULT '',
            sent_at TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )
        """,
    ]


def init_db(db_path: Path | None = None, startups_path: Path = STARTUPS_JSON_PATH) -> None:
    with get_conn(db_path) as conn:
        for stmt in _ddl_statements(conn.is_postgres):
            conn.execute(stmt)

        blob_t = "BYTEA" if conn.is_postgres else "BLOB"
        migrations = [
            "ALTER TABLE startups ADD COLUMN source_type TEXT NOT NULL DEFAULT 'live_harvested'",
            "ALTER TABLE startups ADD COLUMN source_urls_json TEXT NOT NULL DEFAULT '[]'",
            "ALTER TABLE startups ADD COLUMN harvested_at TEXT NOT NULL DEFAULT ''",
            f"ALTER TABLE user_profiles ADD COLUMN cv_content {blob_t}",
            f"ALTER TABLE outreach ADD COLUMN eml_content {blob_t}",
        ]
        for col_sql in migrations:
            try:
                if conn.is_postgres:
                    conn.execute("SAVEPOINT sp_mig")
                conn.execute(col_sql)
                if conn.is_postgres:
                    conn.execute("RELEASE SAVEPOINT sp_mig")
            except Exception:
                if conn.is_postgres:
                    conn.execute("ROLLBACK TO SAVEPOINT sp_mig")

        row = conn.execute("SELECT COUNT(*) AS cnt FROM startups").fetchone()
        existing_count = int(row["cnt"]) if row else 0

    force_reseed = os.getenv("PROFFER_RESEED", "").lower() in {"1", "true", "yes"}
    if startups_path.exists() and (existing_count == 0 or force_reseed):
        seed_startups(startups_path, db_path)


def seed_startups(startups_path: Path = STARTUPS_JSON_PATH, db_path: Path | None = None) -> int:
    items = json.loads(startups_path.read_text(encoding="utf-8"))
    count = 0
    with get_conn(db_path) as conn:
        for s in items:
            domain = s["domain"]
            ver = s.get("verification") or {
                "domain": domain,
                "has_mx": True,
                "mx_records": [],
                "mail_provider": "Unknown",
                "has_spf": False,
                "has_dmarc": False,
                "smtp_probe_status": "not_probed",
                "checked_at": "",
            }
            web_enr = s.get("web_enrichment") or {}
            conn.execute(
                """
                INSERT INTO startups (
                    id, name, domain, website, hq_city, stage, sector, founded_year,
                    one_liner, thesis_tags_json, hiring_focus_json, source_notes,
                    source_type, source_urls_json, harvested_at,
                    verification_json, web_enrichment_json
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    name=excluded.name,
                    domain=excluded.domain,
                    website=excluded.website,
                    hq_city=excluded.hq_city,
                    stage=excluded.stage,
                    sector=excluded.sector,
                    founded_year=excluded.founded_year,
                    one_liner=excluded.one_liner,
                    thesis_tags_json=excluded.thesis_tags_json,
                    hiring_focus_json=excluded.hiring_focus_json,
                    source_notes=excluded.source_notes,
                    source_type=excluded.source_type,
                    source_urls_json=excluded.source_urls_json,
                    harvested_at=excluded.harvested_at,
                    verification_json=excluded.verification_json,
                    web_enrichment_json=excluded.web_enrichment_json
                """,
                (
                    s["id"],
                    s["name"],
                    domain,
                    s["website"],
                    s["hq_city"],
                    s["stage"],
                    s["sector"],
                    s.get("founded_year"),
                    s["one_liner"],
                    json.dumps(s.get("thesis_tags", [])),
                    json.dumps(s.get("hiring_focus", [])),
                    s.get("source_notes", ""),
                    s.get("source_type", "live_harvested"),
                    json.dumps(s.get("source_urls", [])),
                    s.get("harvested_at", ""),
                    json.dumps(ver),
                    json.dumps(web_enr),
                ),
            )
            for f in s.get("founders", []):
                parts = f["name"].lower().split()
                first = "".join(ch for ch in parts[0] if ch.isalnum()) if parts else "founder"
                last = "".join(ch for ch in parts[-1] if ch.isalnum()) if len(parts) > 1 else ""
                default_cands = [
                    {"pattern": "first", "email": f"{first}@{domain}"},
                    {"pattern": "first.last", "email": f"{first}.{last}@{domain}" if last else f"{first}@{domain}"},
                ]
                primary_email = f.get("primary_email") or default_cands[0]["email"]
                cands = f.get("candidate_emails") or default_cands
                conn.execute(
                    """
                    INSERT INTO founders (
                        id, startup_id, name, role, city, bio, education_json,
                        past_companies_json, skills_json, interests_json,
                        email_pattern, primary_email, candidate_emails_json,
                        email_verification_status, email_confidence
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(id) DO UPDATE SET
                        startup_id=excluded.startup_id,
                        name=excluded.name,
                        role=excluded.role,
                        city=excluded.city,
                        bio=excluded.bio,
                        education_json=excluded.education_json,
                        past_companies_json=excluded.past_companies_json,
                        skills_json=excluded.skills_json,
                        interests_json=excluded.interests_json,
                        email_pattern=excluded.email_pattern,
                        primary_email=excluded.primary_email,
                        candidate_emails_json=excluded.candidate_emails_json,
                        email_verification_status=excluded.email_verification_status,
                        email_confidence=excluded.email_confidence
                    """,
                    (
                        f["id"],
                        s["id"],
                        f["name"],
                        f["role"],
                        f.get("city", s["hq_city"]),
                        f.get("bio", ""),
                        json.dumps(f.get("education", [])),
                        json.dumps(f.get("past_companies", [])),
                        json.dumps(f.get("skills", [])),
                        json.dumps(f.get("interests", [])),
                        f.get("email_pattern", "first"),
                        primary_email,
                        json.dumps(cands),
                        f.get("email_verification_status", "mx_verified" if ver.get("has_mx") else "unverified_domain"),
                        float(f.get("email_confidence", 0.72 if ver.get("has_mx") else 0.3)),
                    ),
                )
                count += 1
    return count


def list_founders_with_startups(db_path: Path | None = None) -> list[dict[str, Any]]:
    with get_conn(db_path) as conn:
        rows = conn.execute(
            """
            SELECT
                f.*,
                s.name AS startup_name,
                s.domain AS startup_domain,
                s.website AS startup_website,
                s.hq_city AS startup_hq_city,
                s.stage AS startup_stage,
                s.sector AS startup_sector,
                s.founded_year AS startup_founded_year,
                s.one_liner AS startup_one_liner,
                s.thesis_tags_json,
                s.hiring_focus_json,
                s.source_notes AS startup_source_notes,
                s.source_type AS startup_source_type,
                s.source_urls_json AS startup_source_urls_json,
                s.harvested_at AS startup_harvested_at,
                s.verification_json,
                s.web_enrichment_json
            FROM founders f
            JOIN startups s ON f.startup_id = s.id
            ORDER BY s.name, f.name
            """
        ).fetchall()

    results: list[dict[str, Any]] = []
    for r in rows:
        results.append(
            {
                "id": r["id"],
                "startup_id": r["startup_id"],
                "name": r["name"],
                "role": r["role"],
                "city": r["city"],
                "bio": r["bio"],
                "education": json.loads(r["education_json"]),
                "past_companies": json.loads(r["past_companies_json"]),
                "skills": json.loads(r["skills_json"]),
                "interests": json.loads(r["interests_json"]),
                "email_pattern": r["email_pattern"],
                "primary_email": r["primary_email"],
                "candidate_emails": json.loads(r["candidate_emails_json"]),
                "email_verification_status": r["email_verification_status"],
                "email_confidence": r["email_confidence"],
                "startup": {
                    "id": r["startup_id"],
                    "name": r["startup_name"],
                    "domain": r["startup_domain"],
                    "website": r["startup_website"],
                    "hq_city": r["startup_hq_city"],
                    "stage": r["startup_stage"],
                    "sector": r["startup_sector"],
                    "founded_year": r["startup_founded_year"],
                    "one_liner": r["startup_one_liner"],
                    "thesis_tags": json.loads(r["thesis_tags_json"]),
                    "hiring_focus": json.loads(r["hiring_focus_json"]),
                    "source_notes": r["startup_source_notes"],
                    "source_type": r["startup_source_type"],
                    "source_urls": json.loads(r["startup_source_urls_json"] or "[]"),
                    "harvested_at": r["startup_harvested_at"],
                    "verification": json.loads(r["verification_json"]),
                    "web_enrichment": json.loads(r["web_enrichment_json"]),
                },
            }
        )
    return results


def get_founder_with_startup(founder_id: str, db_path: Path | None = None) -> dict[str, Any] | None:
    items = [item for item in list_founders_with_startups(db_path) if item["id"] == founder_id]
    return items[0] if items else None


def list_startups(db_path: Path | None = None) -> list[dict[str, Any]]:
    with get_conn(db_path) as conn:
        rows = conn.execute("SELECT * FROM startups ORDER BY name").fetchall()
        founder_rows = conn.execute(
            "SELECT id, startup_id, name, role, primary_email, email_verification_status, email_confidence FROM founders"
        ).fetchall()

    founders_by_startup: dict[str, list[dict[str, Any]]] = {}
    for fr in founder_rows:
        founders_by_startup.setdefault(fr["startup_id"], []).append(dict(fr))

    out: list[dict[str, Any]] = []
    for r in rows:
        out.append(
            {
                "id": r["id"],
                "name": r["name"],
                "domain": r["domain"],
                "website": r["website"],
                "hq_city": r["hq_city"],
                "stage": r["stage"],
                "sector": r["sector"],
                "founded_year": r["founded_year"],
                "one_liner": r["one_liner"],
                "thesis_tags": json.loads(r["thesis_tags_json"]),
                "hiring_focus": json.loads(r["hiring_focus_json"]),
                "source_notes": r["source_notes"],
                "source_type": r["source_type"],
                "source_urls": json.loads(r["source_urls_json"] or "[]"),
                "harvested_at": r["harvested_at"],
                "verification": json.loads(r["verification_json"]),
                "web_enrichment": json.loads(r["web_enrichment_json"]),
                "founders": founders_by_startup.get(r["id"], []),
            }
        )
    return out
