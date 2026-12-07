# Proffer — Cold-Emailing Tool for Startups in India

A Mapped-inspired (`mpped.com`) cold-outreach tool built for candidates targeting **startups in India**, using open-source models and free tools with **zero API keys in the repository**.

## Features

1. **Add Your Background (`1. Background`)** — Drag-and-drop CV parser (`PDF`, `DOCX`, `TXT`) + 1-click **Sample CV** (`data/sample_cv.pdf`) + Mapped-style short questions. Displays editable extracted fact chips (`Education`, `Past Companies`, `Skills`, `Projects & Orgs`, `Interests`).
2. **Find the Right Founders (`2. People`)** — Hybrid matcher combining **ONNX `all-MiniLM-L6-v2` semantic similarity** (with TF-IDF offline fallback) and **structured overlap signals** (alma mater, past company, skills, outside-work interests, city/stage) across **98 live-harvested Indian startups (207 founders)** with clickable source provenance links.
3. **Founder Profile View** — Career timeline, education, startup thesis, **Why they matched you** breakdown, and live **DNS MX / SPF / DMARC + non-sending SMTP `RCPT TO` email verification**.
4. **Review & Safe Test-Send (`3. Review & Send`)** — Editable personalized drafts with explicit **Fact Provenance** links (`User Fact ↔ Founder Fact`), tone switching, and **Safe Test Mode** (`Local Outbox .eml`, `Ethereal Webmail`, or `Self-SMTP` to your own inbox—real founders are never emailed).
5. **Track Outreach (`4. Tracker`)** — Pipeline KPIs, status updates (`Drafted`, `Sent (Test)`, `Follow-up Due`, `Replied`, `Coffee Chat Booked`), notes, sent-message inspector, and `.eml` export.
6. **Multi-Provider AI Switching** — Switch cleanly among **Grounded OSS (default, 0 keys)**, **Ollama (local)**, **Gemini API (runtime session key only)**, and **Local HuggingFace CPU**, with explicit handling and automatic fallback for timeouts/no-response, HTTP `429` rate limits, and malformed JSON/bad outputs.

## Project Structure

- `data/indian_startups.json` — Live-harvested dataset of 98 Indian startups & 207 founders (YC India, Peak XV, Blume Ventures, official sites, GitHub) with DNS MX/SPF/DMARC & SMTP probe metadata.
- `data/sample_cv.pdf` — Pre-built sample candidate CV for instant end-to-end testing.
- `scripts/harvest_startups.py` — Live `robots.txt`-compliant harvester pulling Indian startups & founders from YC India, Peak XV, Blume, official sites, and GitHub REST API.
- `scripts/enrich_and_verify.py` — Polite website metadata enricher & live DNS MX / SMTP `RCPT TO` email verifier.
- `backend/` — FastAPI + SQLite + ONNX embeddings + CV parser + multi-provider LLM router + Safe Mailer + `pytest` suite.
- `frontend/` — React + TypeScript + Vite + Tailwind CSS UI.
- `docs/methodology.md` — Complete 9-section Methodology Document ready to copy into Google Docs.

## Quick Start

### 1. Backend
```powershell
cd backend
python -m pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

### 2. Frontend
```powershell
cd frontend
npm install
npm run dev
```
Open http://localhost:5173 in your browser.

### 3. Run Verification & Tests
```powershell
# Run backend tests (API, matching, email verification, LLM fallback handling)
cd backend; python -m pytest -v

# Re-harvest live startups from YC India, Peak XV, and Blume Ventures
python -u scripts/harvest_startups.py --yc-limit 55 --peakxv-limit 35 --blume-limit 25 --write

# Re-run live DNS MX / SMTP probe across Indian startup pool
python -u scripts/enrich_and_verify.py --write --smtp-probe
```

## Deploy to Vercel + Supabase

1. **Database (Supabase Postgres):**
   - In Supabase Dashboard → **Connect** → choose **Transaction pooler** (port `6543`, IPv4-compatible for Vercel serverless).
   - Copy the pooled URI (`postgresql://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:6543/postgres?sslmode=require`).
   - Uploaded CVs and archived `.eml` files are stored directly in Postgres (`BYTEA`) alongside `startups`, `founders`, `user_profiles`, and `outreach`.
2. **Hosting (Vercel Services — Beta):**
   - [vercel.json](file:///c:/Users/gagan/OneDrive/projects/proffer/vercel.json) configures `frontend` (`frontend/`) and `backend` (`backend/`, Python 3.13) as separate services behind one URL (`/api/*` → `backend`, `/*` → `frontend`).
   - Run `vercel login`, set `DATABASE_URL` in Vercel Environment Variables (`vercel env add DATABASE_URL`), and deploy (`vercel --prod`) or import `Gagan2004/fantastic-funicular` in the Vercel Dashboard.
