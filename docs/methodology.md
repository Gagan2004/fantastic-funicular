# Proffer — Cold-Emailing Tool for Startups in India (Methodology Doc)

> **Note for Google Doc Submission:** This document uses the exact 9 headings in the required order from `assessment.md`. Copy/paste cleanly into a Google Doc set to *"Anyone with the link can view"*.

---

## Approach

From reading `mpped.com` (Mapped) and researching Backdoor AI, the core insight is that generic AI cold-email generators fail for two reasons: they invent flimsy compliments that busy startup founders spot instantly, and they force candidates to research, rank, draft, send, and track outreach across disconnected spreadsheets and tabs.

Mapped solves this for investment banking with a clean 4-part workflow:
1. **Add your background:** Upload a CV + answer 2–3 human prompts; show the exact extracted facts ("What we read") so the user trusts what the tool knows.
2. **Find the right people:** Rank targets not by arbitrary job boards, but by **shared factual connections** (alma mater, shared past companies, overlapping skills, outside-work interests) with an explicit reason badge.
3. **Profile view + Review & Send:** Show the person's full career & education timeline side-by-side with a short, editable, truthful personalized draft before sending.
4. **Track outreach:** Keep a lightweight pipeline showing who was contacted, what was sent, and what happened next.

I adapted this exact workflow to **startups in India** (`Proffer`), replacing bankers with Indian startup founders across Seed through Growth stages, adding live domain MX/SPF/DMARC and non-sending SMTP email verification, supporting multi-provider AI switching (**Grounded OSS default, local Ollama, local HuggingFace, and runtime BYO Gemini API** with resilient error/rate-limit fallbacks), and enforcing a strict **Safe Test Mode** so real founders are never emailed during the assignment.

---

## Data sourcing

Instead of scraping third-party sites against their Terms of Service (e.g., LinkedIn or Crunchbase), I built a **100% live, reproducible, `robots.txt`-compliant harvesting pipeline** (`scripts/harvest_startups.py` + `scripts/enrich_and_verify.py`) that produced `data/indian_startups.json` with **98 active Indian startups** and **207 founders**, each tagged with clickable `source_urls[]` and a `harvested_at` timestamp:

1. **Y Combinator India (`yc-oss.github.io/api/companies/all.json` + `ycombinator.com/companies/<slug>`):**
   * Filtered the live `yc-oss` open-source index (`165` active Indian companies) and harvested **55 startups** directly from their individual YC company pages (`ycombinator.com/companies/<slug>` — explicitly allowed by `ycombinator.com/robots.txt`, while strictly skipping `/companies?*` query URLs which `robots.txt` disallows).
   * Extracted startup metadata (`one_liner`, `long_description`, `batch`, `tags`, `city`, `github_url`) and founder records (`full_name`, `title`, and real founder-written `founder_bio` prose).
2. **Peak XV Partners (`peakxv.com/sitemap.xml` → `/companies/<slug>`):**
   * Parsed Peak XV's official sitemap (`robots.txt` explicitly permits crawling) and harvested **35 active India-region startups** with sector, stage, website, and founder names.
3. **Blume Ventures (`blume.vc/sitemap-startups-1.xml`):**
   * Harvested **8 additional Indian startups** from Blume's public sitemap-indexed portfolio pages with city, sector, website, and founder names.
4. **Polite Official-Site & GitHub Enrichment + Domain Deduplication:**
   * Deduplicated across all three directories by canonical root domain (`98` unique domains).
   * Checked each startup's own `/robots.txt` via `urllib.robotparser` before reading up to 160–256 KB of its public homepage (`<title>`, `<meta name="description">`, visible `mailto:` addresses, and tech keywords) plus `api.github.com/orgs/<org>/repos` when a public GitHub org URL was listed.
   * Extracted `education`, `past_companies`, `skills`, and `interests` **strictly from harvested prose** (leaving unmentioned fields empty rather than inventing details).

---

## Email-finding method

Startup founder emails in India follow predictable Google Workspace (`first@domain`, `first.last@domain`) or Microsoft 365 conventions, unlike large legacy enterprises. My pipeline combines **deterministic pattern generation**, **live DNS inspection**, and **non-sending SMTP `RCPT TO` probing**:

1. **Pattern Candidate Generation:** Given a founder's name and verified startup domain, generate ranked patterns:
   `first@domain` → `first.last@domain` → `f.last@domain` → `firstlast@domain` → `f@domain`.
2. **Live DNS MX, SPF, and DMARC Inspection (`dnspython`):**
   * Identifies whether the domain accepts mail and identifies the mail provider (`Google Workspace`, `Microsoft 365`, `Amazon SES`, `TrendMicro`, `Proofpoint`, `SpamExperts`).
   * Across our **98 live-harvested startups**, live DNS resolution verified:
     * **97 / 98** domains resolved active DNS records (**82 Google Workspace**, **8 Microsoft 365**, **6 specialized relays**, **2 missing/none**).
     * **88 / 98** domains publish SPF (`v=spf1`) records and **86 / 98** publish DMARC (`v=dmarc1`) records, with **92 / 98** official websites returning HTTP `200 OK`.
3. **Non-Sending SMTP `RCPT TO` Verification + Catch-All Detection:**
   * Connects to the primary MX server on port 25, sends `EHLO` → `MAIL FROM` → `RCPT TO:<candidate>`, and probes a bogus address (`proffer-nonexistent-991827@domain`) **without ever issuing `DATA`**.
   * When port 25 is open, exact `250 OK` responses on non-catch-all domains promote that pattern to `smtp_verified` (**0.92 confidence**). When residential/ISP outbound port 25 is throttled or blocked (`port25_blocked` across `97` checks in our batch burst run), the pipeline degrades gracefully rather than failing—producing across **207 founders**: **2 `public_verified`** (`0.96`), **188 `mx_spf_verified`** (`0.80`), **16 `mx_verified`** (`0.72`), and **1 `unverified_domain`** (`0.25`). Users can also trigger an on-demand single-founder live MX/SMTP check from the UI.

### Cost per 1,000 Founders

| Approach | Infrastructure / Tooling | Cost per 1,000 Founders | Notes |
| --- | --- | --- | --- |
| **Local Self-Hosted (Our Assignment Build)** | Python `dnspython` + `smtplib` + official company sites + public YC/press directories | **\$0.00** | Uses local machine + free DNS; works out of the box when port 25 isn't ISP-blocked. |
| **Scale DIY (Production Cloud Worker)** | 1× \$5/mo Hetzner/DigitalOcean VPS (unblocked outbound port 25, clean PTR/rDNS) + rotating residential check only for strict MX gateways (~15% of domains) | **~\$1.00 – \$1.50** | A single \$5/mo VPS can verify 1,000+ domains/hour (~4,000+ founders/month) at negligible compute cost; optional fallback API (e.g. ZeroBounce/MillionVerifier) only on ambiguous `catch_all` / `port25_blocked` ~150 leads (~$\$1.00$). |
| **Commercial Enrichment SaaS (Baseline)** | Hunter.io / Apollo / Lusha paid credits | **\$49 – \$150** | 30×–100× more expensive and unnecessary for focused 1-to-1 founder outreach. |

---

## Matching and personalisation

### 1. Hybrid Matching & Ranking (`backend/app/services/matcher.py`)
Pure vector similarity often ranks buzzword-heavy profiles ahead of genuine warm connections, while pure keyword matching misses semantic domain overlap (e.g., *"built low-latency speech models"* ↔ *"Indic voice AI"*). Proffer blends both into an explainable **0–100 score**:
* **Structured Shared-Fact Signals (60% max contribution):**
  * **Exact Alma Mater (+24 pts)** or **Alumni Network (+11 pts)** (e.g., `IIT Bombay` ↔ `IIT Bombay`, or `IIT` / `BITS` / `NIT` / `IIM` networks).
  * **Shared Past Company (+20 pts)** (e.g., both worked at `Razorpay`, `Rubrik`, `Amazon`, `Flipkart`, `Google`, `Microsoft`).
  * **Overlapping Skills & Startup Thesis (up to +18 pts)** (e.g., `AI Agents`, `Python`, `UPI`, `Kubernetes`).
  * **Shared Personal / Outside-Work Interests (up to +14 pts)** (e.g., `Open Source`, `Running`, `Chess`, `Hackathons`).
  * **City & Stage Fit (up to +10 pts)**.
* **Dense Semantic Similarity (40% max contribution):**
  * Runs **ONNX Runtime `sentence-transformers/all-MiniLM-L6-v2`** (384-dim embeddings) locally on CPU with an automatic `scikit-learn` TF-IDF fallback if offline.
* Every match surfaces a crisp **Primary Connection pill** (in the spirit of Mapped) and a human-readable explanation sentence.

### 2. Keeping Emails True and Personal (`backend/app/services/email_generator.py`)
* **Fact-Grounded Default:** Instead of letting an LLM hallucinate praise (*"Loved your recent Series C feature..."*), the default `Grounded OSS` synthesizer composes every email strictly from verified `shared_facts`, one real candidate proof-point from the CV (`past_companies`, `projects_orgs`, or `skills`), and the startup's documented `one_liner` / `hiring_focus`.
* **Fact Provenance Display:** Every draft renders explicit provenance chips (`User Fact ↔ Founder Fact`) below the editor so the user can verify every claim before sending.
* **Post-Generation Guardrails for Optional LLMs (Ollama / Gemini / Local HF):** When a user switches to Ollama, Gemini API, or Local HF, outputs are forced into strict JSON, validated via Pydantic, checked for unfilled `[Placeholder]` tokens and word-count bounds (25–230 words), and automatically fall back to `Grounded OSS` on timeout, malformed JSON, or HTTP `429` rate limits.

---

## Tools and AI used

* **Zero-Key Default Models (Open Source):**
  * `sentence-transformers/all-MiniLM-L6-v2` (exported ONNX weights via `onnxruntime` + `tokenizers`) for fast CPU-only semantic matching (~90 MB, zero GPU required, avoids global PyTorch/TorchVision binary incompatibilities).
  * `scikit-learn` `TfidfVectorizer` as deterministic offline fallback.
  * `pdfplumber` + `pypdf` + `python-docx` for local CV parsing.
* **Switchable Generative Backends (User-Selectable in UI):**
  * **Grounded OSS:** Deterministic slot + provenance-tracked synthesizer (default, \$0, zero latency).
  * **Ollama:** Local REST integration (`http://localhost:11434/api/chat`, e.g., `llama3.2:3b`, `qwen2.5:3b`) with model discovery (`/api/tags`).
  * **Gemini API (Optional Runtime BYO Key):** Connects via `httpx` to `gemini-2.5-flash` using a key held strictly in browser session memory (never committed to git or stored in files), with `429`/`503` cooldowns, `Retry-After` respect, and automatic fallback.
  * **Local HuggingFace CPU:** Optional lazy-loaded `transformers` runner (`Qwen/Qwen2.5-0.5B-Instruct`).
* **AI Coding Tools Used:** Built with Antigravity AI coding assistant for architecture design, dataset structuring, backend/frontend implementation, and automated test generation.

---

## Tech stack and architecture

* **Backend:** Python 3.13 + **FastAPI** + **SQLite** (`proffer.db`) + `dnspython` + `smtplib` + `httpx` + `onnxruntime`.
  * *Why:* Python gives direct access to best-in-class PDF parsing, DNS/SMTP protocol libraries, and local ONNX/ML inference inside a single lightweight process with zero external database infrastructure.
* **Frontend:** **React 18 + TypeScript + Vite + Tailwind CSS v4** (`lucide-react` icons, `Instrument Serif` + `Inter` + `JetBrains Mono` typography).
  * *Why:* Delivers an editorial, responsive, Mapped-inspired 4-step workbench (`1. Background` → `2. People` + Profile Drawer → `3. Review & Send` → `4. Tracker`) plus live modals for Startup DB inspection and AI Engine switching.
* **Safe Delivery Layer (`backend/app/services/mailer.py`):**
  * Enforces `SAFE_TEST_MODE=true` to block emailing real startup domains. Supports **Local Outbox (RFC-2822 `.eml` with CV attachment)**, **Ethereal free SMTP webmail sandbox**, and **runtime self-SMTP** (sending strictly to the user's own test address).

---

## Costs

* **Current Assignment Run Cost:** **\$0.00**
  * Local CPU execution (`16 GB RAM`, no GPU needed), free public DNS lookups, zero paid API keys, local SQLite storage, and free local `.eml` / Ethereal test delivery.
* **Estimated Cost at Scale (e.g., 1,000 Active Candidates / Month, 25 Emails Each = 25,000 Drafts):**
  * **Compute & Database:** 1× small VPS / Fly.io / Railway instance + managed Postgres: **~\$15 – \$25 / month**.
  * **Email Verification (assuming 5,000 new founders enriched/month):** \$5/mo clean-IP SMTP worker + selective catch-all fallback = **~\$7 / month**.
  * **AI Matching & Drafting:**
    * With self-hosted ONNX MiniLM embeddings + Grounded OSS / quantized 3B model on a single GPU or CPU batch worker: **~\$0 – \$20 / month**.
    * Even if routing 25,000 personalized drafts (~500 input + 200 output tokens each = 12.5M input + 5M output tokens) through Gemini 2.5 Flash: **~\$4 – \$6 / month** total across all 1,000 users (< **\$0.03 / user / month**).
  * **Total Unit Cost at 1,000 Users:** **~\$0.03 – \$0.05 per active user / month**.

---

## Limitations and trade-offs

1. **Sample Size & Public Bio Completeness:** **98 startups (207 founders)** is a verified, live-harvested sample across YC India, Peak XV, and Blume rather than an exhaustive 10,000-company index. Public VC/accelerator pages (`Peak XV`, `Blume`) list founder names and company theses but often omit full education/employment histories (`29/207` founders had universities and `35/207` had prior companies explicitly stated in public directory bios). Rather than fabricating missing education or interests, Proffer leaves unverified fields blank and falls back to semantic + domain-skill matching.
2. **Port-25 Egress & Catch-All Mail Servers:** Residential ISPs frequently block or throttle outbound port 25 during batch SMTP probing (`port25_blocked`), and many Google Workspace startup domains enable catch-all routing. Production verification therefore requires a clean-IP cloud VPS (\$5/mo) plus selective secondary verification (~15% ambiguous leads).
3. **No Automatic Gmail Inbox Reply Polling Yet:** The Outreach Tracker supports manual status updates (`Sent (Test)`, `Follow-up Due`, `Replied`, `Coffee Chat Booked`) and notes. Automatic OAuth Gmail reply/bounce detection was intentionally cut to avoid storing user OAuth tokens or requiring Google Cloud app verification in this assignment.
4. **CPU-Only Default AI:** Because the assignment forbids paid API keys by default and local CUDA GPUs are unavailable, `Grounded OSS` relies on structured template synthesis + ONNX embeddings out of the box, while full generative LLM rewriting is opt-in via Ollama, Gemini BYO key, or Local HF.

---

## Beyond the product

If taking Proffer forward as founder/product owner:

1. **Automated "Warm Trigger" Signals (Timing > Static Bio):** Cold emails convert 3×–5× higher when timed to an event—a startup just raised Seed/Series A, launched on Product Hunt/Hacker News, merged a major open-source PR, or opened a new Bengaluru engineering hub. Watching RSS/press/GitHub activity feeds and bubbling *"Why reach out THIS week"* triggers would transform static matching into timely outreach.
2. **Reply-Loop Learning & Deliverability Feedback:** Pair Gmail/Outlook OAuth (with strict user consent) to auto-detect bounces and real founder replies, feeding aggregate domain pattern accuracy (`first@` vs `first.last@`) back into the database and flagging which shared hooks (`Alma Mater` vs `Shared Open-Source Project`) yield the highest reply rate.
3. **Two-Sided Founder Opt-In ("Reverse Mapped"):** Once candidates craft thoughtful, high-signal notes, let startups opt into a *"Founder Office Hours"* badge—showing response SLA and preferred outreach topics—turning cold emails from noisy spam into curated builder-to-founder conversations.
4. **Scale Engineering:** Move from SQLite to Postgres + `pgvector` for sub-10ms ANN retrieval across 50,000+ startup leaders, shard SMTP/MX verification across rate-limited worker queues (`Celery`/`BullMQ`) respecting per-MX-domain connection caps, and enforce per-candidate daily send caps (e.g., max 10–15 high-conviction emails/day) to protect sender domain reputation.
