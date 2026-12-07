# What Happens When You Click **"Find Right Founders"**

Clicking **"Find Right Founders"** in Step 1 ([BackgroundStep.tsx](file:///c:/Users/gagan/OneDrive/projects/proffer/frontend/src/components/BackgroundStep.tsx#L418-L433)) saves your edited candidate profile to SQLite, switches the UI to Step 2 (`People`), and runs the hybrid semantic + structured ranking pipeline across all founders in the database.

---

## End-to-End Sequence

```mermaid
sequenceDiagram
    actor User
    participant BG as BackgroundStep.tsx
    participant App as App.tsx
    participant API as FastAPI (main.py)
    participant DB as SQLite (db.py)
    participant Matcher as matcher.py
    participant People as PeopleStep.tsx

    User->>BG: Click "Find Right Founders"
    BG->>API: POST /api/profile (facts, raw_cv_text, ai_config)
    API->>DB: INSERT INTO user_profiles (...)
    DB-->>API: ProfileResponse (id, facts, updated_at)
    API-->>BG: 200 OK (ProfileResponse)
    BG->>App: onProfileSaved(saved) + onProceedToMatches()
    App->>App: setTab("people")
    App->>API: GET /api/matches?profile_id=<id>
    API->>DB: SELECT user_profiles + JOIN founders & startups
    API->>Matcher: score_and_rank_founders(facts, founders)
    Matcher->>Matcher: ONNX all-MiniLM-L6-v2 embeddings (or TF-IDF fallback)
    Matcher->>Matcher: Structured overlap signals + primary_connection + reason
    Matcher-->>API: Sorted ranked list + semantic_engine
    API-->>App: 200 OK (matches, semantic_engine)
    App->>People: Render ranked table + pre-select top 3 founders
```

---

## Step-by-Step Execution Breakdown

### 1. Frontend Button Click & Profile Save (`BackgroundStep.tsx` → `App.tsx`)
1. In [BackgroundStep.tsx](file:///c:/Users/gagan/OneDrive/projects/proffer/frontend/src/components/BackgroundStep.tsx#L147-L165), clicking **"Find Right Founders"** invokes `handleSaveAndContinue()`.
2. It sets `saving = true` and sends `POST /api/profile` via `saveProfile(...)` in [api.ts](file:///c:/Users/gagan/OneDrive/projects/proffer/frontend/src/api.ts#L54-L70) with:
   - `name` (defaults to `"Candidate"` if blank), `email`, `raw_cv_text`, `cv_filename`
   - `facts` (`CandidateFacts`: `education`, `past_companies`, `certifications`, `skills`, `projects_orgs`, `interests`, `current_city`, `hometown`, `target_roles`, `target_stages`, `outside_work_story`, `source_map`)
   - `ai_config` (active provider settings)
3. Once `POST /api/profile` returns, `handleSaveAndContinue()` calls:
   - `onProfileSaved(saved)` → triggers `handleProfileSaved(saved)` in [App.tsx](file:///c:/Users/gagan/OneDrive/projects/proffer/frontend/src/App.tsx#L93-L97), which stores `profile`, starts `refreshMatches(saved.id)` (`GET /api/matches?profile_id=...`), and refreshes `outreachItems` (`GET /api/outreach?profile_id=...`).
   - `onProceedToMatches()` → calls `setTab("people")` in [App.tsx](file:///c:/Users/gagan/OneDrive/projects/proffer/frontend/src/App.tsx#L219-L225), switching immediately to the ranked **People** view (showing a loading spinner while `refreshMatches` completes).

---

### 2. Backend Profile Persistence (`POST /api/profile`)
In [main.py](file:///c:/Users/gagan/OneDrive/projects/proffer/backend/app/main.py#L189-L228):
1. `save_profile()` validates the payload against `ProfileSaveRequest` (`models.py`).
2. **Conditional re-parse guard:** Only if `raw_cv_text` is non-empty **and** `education`, `past_companies`, and `skills` are all empty (e.g., someone pasted raw CV text manually without uploading a file), it calls `extract_facts_with_provider(...)` first. Otherwise, your edited chips are preserved exactly as submitted.
3. `_save_profile_row()` inserts a new row into SQLite `user_profiles` and returns `ProfileResponse` with the new `profile_id`.

---

### 3. Fetching & Ranking Founders (`GET /api/matches`)
In [main.py](file:///c:/Users/gagan/OneDrive/projects/proffer/backend/app/main.py#L240-L294):
1. Loads `facts_json` for `profile_id` from `user_profiles`.
2. Calls `list_founders_with_startups(DB_PATH)` in [db.py](file:///c:/Users/gagan/OneDrive/projects/proffer/backend/app/db.py#L229-L291), joining `founders` with `startups` (e.g., all 207 founders across 98 Indian startups).
3. Calls `score_and_rank_founders(facts, founders)` in [matcher.py](file:///c:/Users/gagan/OneDrive/projects/proffer/backend/app/services/matcher.py#L159-L363).

---

### 4. Hybrid Scoring Engine (`score_and_rank_founders`)
`score_and_rank_founders` computes two complementary signal families for every founder:

#### A. Dense Semantic Similarity (up to **34 pts**)
1. Builds one candidate text string (`_candidate_text`) combining:
   `education | past_companies | certifications | skills | projects_orgs | interests | outside_work_story | target_roles | current_city`.
2. Builds one document string (`_founder_text`) per founder combining:
   `name | role | bio | education schools & fields | past_companies | skills | interests | startup name | sector | one_liner | thesis_tags | hiring_focus`.
3. `compute_semantic_similarities(...)` encodes `[cand_doc] + founder_docs` using:
   - **Primary (`onnx_minilm_l6_v2`)**: Cached `ONNXEmbedder` (`sentence-transformers/all-MiniLM-L6-v2`, 384-dim mean-pooled & L2-normalized embeddings on CPU via `onnxruntime`).
   - **Fallback (`tfidf_fallback`)**: `scikit-learn` `TfidfVectorizer(stop_words="english", ngram_range=(1, 2))` + cosine similarity if ONNX is unavailable.
4. Maps raw cosine similarity `[0.08, 0.66]` linearly to `[0.0, 34.0]` points (`norm_sim = clamp((sim - 0.08) / 0.58, 0, 1); sem_pts = round(norm_sim * 34.0, 1)`).

#### B. Structured Shared-Fact Signals
| Signal | Matching Logic | Max Points | Priority for Connection Pill |
| --- | --- | --- | --- |
| **Alma Mater** | Exact school substring match (`+24 pts`), or same `IIT` / `NIT` / `BITS` / `IIM` / `IIIT` network (`+11 pts`) | **24** | `100` (exact) / `65` (network) |
| **Past Company** | Canonicalized employer match (`_canon_company`) against founder's `past_companies` (`+20 pts`) | **20** | `95` (`Ex-<Company>`) |
| **Shared Interest** | Overlap between `facts.interests` (or `outside_work_story` tokens ≥ 4 chars) and `founder.interests` (`+7 pts` each) | **14** | `84` |
| **Skill & Focus** | Overlap between `facts.skills` and `founder.skills + startup.thesis_tags` (`+6 pts` each) | **18** | `78` |
| **City & Stage** | `current_city` matches founder/HQ city (`+6 pts`), `startup.stage` in `target_stages` (`+4 pts`) | **10** | `40` (`<City> · <Sector>`) |

- **Final Score**: Clamped to integer `[18, 99]`:
  `total_score = round(clamp(sem_pts + alma_pts + comp_pts + skill_pts + interest_pts + loc_pts, 18, 99))`
- **Sorting & Rank Assignment**: Sorted descending by `(score, founder.email_confidence)` and assigned `rank = 1..N`.
- **Connection Pill & Reason Summary**: Picks the highest-priority `primary_connection` badge (falling back to the startup's primary sector if no structured overlap matched) and builds `reason_summary` citing up to 3 matched `shared_facts`.

---

### 5. Rendering the Ranked Results (`PeopleStep.tsx`)
1. `GET /api/matches` returns `{ profile_id, semantic_engine, total_founders, filtered_count, matches }`.
2. In [App.tsx](file:///c:/Users/gagan/OneDrive/projects/proffer/frontend/src/App.tsx#L60-L64), `matches` and `semanticEngine` update, and if `selectedIds` is empty, the **top 3 founders** are auto-selected for batch email drafting.
3. [PeopleStep.tsx](file:///c:/Users/gagan/OneDrive/projects/proffer/frontend/src/components/PeopleStep.tsx) renders the ranked table (`Rank`, `Person`, `Startup`, `City`, `Connection` pill, `reason_summary`, and `Match` score), along with instant client-side filters for search query, Sector, Indian Hub, and Stage.
