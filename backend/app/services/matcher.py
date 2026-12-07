"""Hybrid semantic + structured-fact founder matching & ranking engine.

Combines:
1. Dense semantic similarity (40%): ONNX all-MiniLM-L6-v2 embeddings (CPU-fast, zero GPU)
   with automatic scikit-learn TF-IDF cosine fallback if offline.
2. Explainable structured overlap signals (60%):
   - Alma mater / college network match (exact school or IIT/NIT/BITS/IIM network)
   - Past company overlap (exact or alumni ecosystem)
   - Technical / domain skill overlap
   - Outside-work / interest overlap
   - City & startup stage alignment
"""

from __future__ import annotations

import hashlib
import logging
import math
import os
import re
from collections import Counter
from functools import lru_cache
from typing import Any

import numpy as np

from app.config import EMBEDDING_MODEL_ID
from app.models import CandidateFacts

logger = logging.getLogger(__name__)

_STOPWORDS = {
    "a", "an", "and", "are", "as", "at", "be", "by", "for", "from", "has", "he",
    "in", "is", "it", "its", "of", "on", "or", "that", "the", "to", "was", "were",
    "will", "with", "this", "their", "our", "your", "we", "you",
}


def _norm(val: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", val.lower()).strip()


def _network_tag(school: str) -> str:
    low = school.lower()
    if "iit " in low or low.startswith("iit"):
        return "IIT Network"
    if "nit " in low or "nitk" in low or low.startswith("nit"):
        return "NIT Network"
    if "bits" in low:
        return "BITS Pilani Network"
    if "iim " in low or low.startswith("iim"):
        return "IIM Network"
    if "iiit" in low:
        return "IIIT Network"
    return ""


def _canon_company(name: str) -> str:
    low = _norm(name)
    low = re.sub(r"\(.*?\)", "", low).strip()
    if "meta" in low or "facebook" in low:
        return "meta"
    if "jp morgan" in low or "j p morgan" in low:
        return "jpmorgan"
    if "mckinsey" in low:
        return "mckinsey"
    if "zomato" in low or "runnr" in low:
        return "zomato"
    return low


class ONNXEmbedder:
    """Zero-PyTorch-dependency quantized ONNX MiniLM-L6-v2 sentence embedder."""

    def __init__(self, model_id: str = EMBEDDING_MODEL_ID) -> None:
        import onnxruntime as ort
        from huggingface_hub import hf_hub_download
        from tokenizers import Tokenizer

        # Prefer the ~22 MB uint8-quantized ONNX export over the 86 MB FP32 graph so
        # serverless environments (e.g. Vercel's RAM-backed /tmp + 2 GB limit) stay
        # far below OOM limits.
        candidates: list[tuple[str, str]] = (
            [("Xenova/all-MiniLM-L6-v2", "onnx/model_quantized.onnx"), (model_id, "onnx/model.onnx")]
            if model_id == "sentence-transformers/all-MiniLM-L6-v2"
            else [(model_id, "onnx/model_quantized.onnx"), (model_id, "onnx/model.onnx")]
        )

        tok_path: str | None = None
        onnx_path: str | None = None
        last_exc: Exception | None = None
        for local_only in (True, False):
            for repo_id, onnx_file in candidates:
                try:
                    tok_path = hf_hub_download(repo_id, "tokenizer.json", local_files_only=local_only)
                    onnx_path = hf_hub_download(repo_id, onnx_file, local_files_only=local_only)
                    break
                except Exception as exc:
                    last_exc = exc
            if tok_path and onnx_path:
                break

        if not tok_path or not onnx_path:
            raise RuntimeError(f"Unable to load ONNX MiniLM files: {last_exc}")

        self.tokenizer = Tokenizer.from_file(tok_path)
        self.tokenizer.enable_padding()
        self.tokenizer.enable_truncation(max_length=96)

        sess_opts = ort.SessionOptions()
        # Disable ORT's pre-allocated memory arena & pattern cache to bound peak RSS.
        sess_opts.enable_cpu_mem_arena = False
        sess_opts.enable_mem_pattern = False
        sess_opts.intra_op_num_threads = 1
        sess_opts.inter_op_num_threads = 1

        self.session = ort.InferenceSession(onnx_path, sess_options=sess_opts, providers=["CPUExecutionProvider"])
        self.input_names = {inp.name for inp in self.session.get_inputs()}

    def encode(self, texts: list[str], batch_size: int = 8) -> np.ndarray:
        if not texts:
            return np.zeros((0, 384), dtype=np.float32)

        chunks: list[np.ndarray] = []
        for start in range(0, len(texts), max(1, batch_size)):
            batch = texts[start : start + batch_size]
            enc = self.tokenizer.encode_batch(batch)
            ids = np.array([e.ids for e in enc], dtype=np.int64)
            mask = np.array([e.attention_mask for e in enc], dtype=np.int64)
            feeds: dict[str, np.ndarray] = {"input_ids": ids, "attention_mask": mask}
            if "token_type_ids" in self.input_names:
                feeds["token_type_ids"] = np.zeros_like(ids, dtype=np.int64)
            out = self.session.run(None, feeds)[0]
            mask_exp = np.expand_dims(mask, -1)
            emb = (out * mask_exp).sum(axis=1) / np.clip(mask_exp.sum(axis=1), 1e-9, None)
            norms = np.clip(np.linalg.norm(emb, axis=1, keepdims=True), 1e-9, None)
            chunks.append((emb / norms).astype(np.float32))
        return chunks[0] if len(chunks) == 1 else np.vstack(chunks)


_FOUNDER_EMB_CACHE: dict[str, np.ndarray] = {}


@lru_cache(maxsize=1)
def _get_embedder() -> ONNXEmbedder | None:
    if os.getenv("PROFFER_DISABLE_ONNX", "").strip().lower() in {"1", "true", "yes"}:
        return None
    try:
        return ONNXEmbedder(EMBEDDING_MODEL_ID)
    except Exception as exc:
        logger.warning("Falling back to TF-IDF semantic similarity: %s", exc)
        return None


def _tokenize_ngrams(text: str) -> list[str]:
    words = [w for w in re.findall(r"[a-z0-9]+", text.lower()) if len(w) > 1 and w not in _STOPWORDS]
    bigrams = [f"{words[i]}_{words[i + 1]}" for i in range(len(words) - 1)]
    return words + bigrams


def compute_tfidf_cosine_numpy(candidate_text: str, founder_texts: list[str]) -> list[float]:
    """Lightweight pure-NumPy TF-IDF cosine similarity fallback (zero scipy/sklearn footprint)."""
    docs = [_tokenize_ngrams(candidate_text)] + [_tokenize_ngrams(t) for t in founder_texts]
    df: Counter[str] = Counter()
    for doc in docs:
        df.update(set(doc))
    vocab = {term: idx for idx, term in enumerate(df.keys())}
    if not vocab:
        return [0.0] * len(founder_texts)

    n_docs = len(docs)
    idf = np.array([math.log((1.0 + n_docs) / (1.0 + df[term])) + 1.0 for term in vocab], dtype=np.float32)

    mat = np.zeros((n_docs, len(vocab)), dtype=np.float32)
    for r, doc in enumerate(docs):
        counts = Counter(doc)
        for term, cnt in counts.items():
            mat[r, vocab[term]] = (1.0 + math.log(cnt)) * idf[vocab[term]]

    norms = np.clip(np.linalg.norm(mat, axis=1, keepdims=True), 1e-9, None)
    mat /= norms
    sims = (mat[1:] @ mat[0:1].T).reshape(-1).tolist()
    return [max(0.0, min(1.0, float(s))) for s in sims]


def _encode_founder_texts_cached(embedder: ONNXEmbedder, founder_texts: list[str]) -> np.ndarray:
    cache_key = hashlib.sha256("\n".join(founder_texts).encode("utf-8")).hexdigest()
    cached = _FOUNDER_EMB_CACHE.get(cache_key)
    if cached is not None and cached.shape[0] == len(founder_texts):
        return cached
    f_vecs = embedder.encode(founder_texts, batch_size=8)
    if len(_FOUNDER_EMB_CACHE) >= 2:
        _FOUNDER_EMB_CACHE.clear()
    _FOUNDER_EMB_CACHE[cache_key] = f_vecs
    return f_vecs


def compute_semantic_similarities(candidate_text: str, founder_texts: list[str]) -> tuple[list[float], str]:
    if not founder_texts:
        return [], "none"
    embedder = _get_embedder()
    if embedder is not None:
        try:
            c_vec = embedder.encode([candidate_text], batch_size=1)
            f_vecs = _encode_founder_texts_cached(embedder, founder_texts)
            sims = (f_vecs @ c_vec.T).reshape(-1).tolist()
            return [max(0.0, min(1.0, float(s))) for s in sims], "onnx_minilm_l6_v2"
        except Exception as exc:
            logger.warning("ONNX inference failed, using TF-IDF fallback: %s", exc)

    return compute_tfidf_cosine_numpy(candidate_text, founder_texts), "tfidf_fallback"


def _candidate_text(facts: CandidateFacts) -> str:
    parts = [
        " ".join(facts.education),
        " ".join(facts.past_companies),
        " ".join(facts.certifications),
        " ".join(facts.skills),
        " ".join(facts.projects_orgs),
        " ".join(facts.interests),
        facts.outside_work_story,
        " ".join(facts.target_roles),
        facts.current_city,
    ]
    return " | ".join(p for p in parts if p).strip() or "software product startups India"


def _founder_text(f: dict[str, Any]) -> str:
    s = f["startup"]
    edu = " ".join(f"{e.get('school', '')} {e.get('field', '')}" for e in f.get("education", []))
    comps = " ".join(c.get("company", "") for c in f.get("past_companies", []))
    parts = [
        f["name"],
        f["role"],
        f["bio"],
        edu,
        comps,
        " ".join(f.get("skills", [])),
        " ".join(f.get("interests", [])),
        s["name"],
        s["sector"],
        s["one_liner"],
        " ".join(s.get("thesis_tags", [])),
        " ".join(s.get("hiring_focus", [])),
    ]
    return " | ".join(p for p in parts if p)


def score_and_rank_founders(
    facts: CandidateFacts,
    founders: list[dict[str, Any]],
) -> tuple[list[dict[str, Any]], str]:
    if not founders:
        return [], "none"

    cand_doc = _candidate_text(facts)
    founder_docs = [_founder_text(f) for f in founders]
    sims, sem_engine = compute_semantic_similarities(cand_doc, founder_docs)

    cand_schools = [_norm(s) for s in facts.education if s.strip()]
    cand_networks = {_network_tag(s) for s in facts.education if _network_tag(s)}
    cand_companies = {_canon_company(c): c for c in facts.past_companies if c.strip()}
    cand_skills = {_norm(sk): sk for sk in facts.skills if sk.strip()}
    cand_interests = {_norm(it): it for it in facts.interests if it.strip()}
    cand_city = _norm(facts.current_city)
    target_stages = {_norm(st) for st in facts.target_stages if st.strip()}

    ranked: list[dict[str, Any]] = []
    for f, sim in zip(founders, sims):
        s = f["startup"]
        shared_facts: list[dict[str, Any]] = []

        # 1. Alma mater match
        alma_pts = 0.0
        primary_candidates: list[tuple[int, str]] = []
        f_schools = [e.get("school", "") for e in f.get("education", []) if e.get("school")]
        for fs in f_schools:
            nfs = _norm(fs)
            exact = next((orig for orig, ns in zip(facts.education, cand_schools) if ns and (ns in nfs or nfs in ns)), None)
            if exact:
                alma_pts = 24.0
                shared_facts.append(
                    {
                        "category": "Alma Mater",
                        "user_fact": exact,
                        "founder_fact": fs,
                        "label": fs,
                    }
                )
                primary_candidates.append((100, fs))
                break
        if alma_pts == 0.0:
            for fs in f_schools:
                net = _network_tag(fs)
                if net and net in cand_networks:
                    alma_pts = 11.0
                    shared_facts.append(
                        {
                            "category": "Alumni Network",
                            "user_fact": next((e for e in facts.education if _network_tag(e) == net), net),
                            "founder_fact": fs,
                            "label": net,
                        }
                    )
                    primary_candidates.append((65, net))
                    break

        # 2. Past company overlap
        comp_pts = 0.0
        for pc in f.get("past_companies", []):
            fc = pc.get("company", "")
            cfc = _canon_company(fc)
            for cc_key, cc_orig in cand_companies.items():
                if cc_key and cfc and (cc_key in cfc or cfc in cc_key):
                    comp_pts = 20.0
                    shared_facts.append(
                        {
                            "category": "Past Company",
                            "user_fact": cc_orig,
                            "founder_fact": fc,
                            "label": f"Ex-{cc_orig}",
                        }
                    )
                    primary_candidates.append((95, f"Ex-{cc_orig}"))
                    break
            if comp_pts > 0:
                break

        # 3. Skills & Startup Thesis overlap
        f_skill_pool = list(f.get("skills", [])) + list(s.get("thesis_tags", []))
        matched_skills: list[str] = []
        for fsk in f_skill_pool:
            nfsk = _norm(fsk)
            for csk_norm, csk_orig in cand_skills.items():
                if csk_norm and nfsk and (csk_norm == nfsk or csk_norm in nfsk or nfsk in csk_norm):
                    if csk_orig not in matched_skills:
                        matched_skills.append(csk_orig)
                        shared_facts.append(
                            {
                                "category": "Skill & Focus",
                                "user_fact": csk_orig,
                                "founder_fact": fsk,
                                "label": csk_orig,
                            }
                        )
        skill_pts = min(18.0, len(matched_skills) * 6.0)
        if matched_skills:
            primary_candidates.append((78, matched_skills[0]))

        # 4. Interests & Outside-work overlap
        matched_interests: list[str] = []
        f_interests = list(f.get("interests", []))
        for fi in f_interests:
            nfi = _norm(fi)
            for ci_norm, ci_orig in cand_interests.items():
                if ci_norm and nfi and (ci_norm in nfi or nfi in ci_norm):
                    if ci_orig not in matched_interests:
                        matched_interests.append(ci_orig)
                        shared_facts.append(
                            {
                                "category": "Shared Interest",
                                "user_fact": ci_orig,
                                "founder_fact": fi,
                                "label": fi,
                            }
                        )
        # Also match outside_work_story keywords directly against founder interests
        if not matched_interests and facts.outside_work_story:
            story_low = facts.outside_work_story.lower()
            for fi in f_interests:
                tokens = [t for t in _norm(fi).split() if len(t) >= 4]
                if any(t in story_low for t in tokens):
                    matched_interests.append(fi)
                    shared_facts.append(
                        {
                            "category": "Shared Interest",
                            "user_fact": fi,
                            "founder_fact": fi,
                            "label": fi,
                        }
                    )
        interest_pts = min(14.0, len(matched_interests) * 7.0)
        if matched_interests:
            primary_candidates.append((84, matched_interests[0]))

        # 5. Location & stage alignment
        loc_pts = 0.0
        if cand_city and (cand_city in _norm(f.get("city", "")) or cand_city in _norm(s["hq_city"])):
            loc_pts += 6.0
            shared_facts.append(
                {
                    "category": "City",
                    "user_fact": facts.current_city,
                    "founder_fact": s["hq_city"],
                    "label": s["hq_city"],
                }
            )
            primary_candidates.append((40, f"{s['hq_city']} · {s['sector'].split('&')[0].strip()}"))

        if target_stages and _norm(s["stage"]) in target_stages:
            loc_pts += 4.0

        # 6. Semantic score (scaled smoothly from cosine similarity [0.10, 0.72] -> [0, 34])
        norm_sim = max(0.0, min(1.0, (sim - 0.08) / 0.58))
        sem_pts = round(norm_sim * 34.0, 1)

        total_raw = sem_pts + alma_pts + comp_pts + skill_pts + interest_pts + loc_pts
        total_score = int(round(max(18.0, min(99.0, total_raw))))

        if primary_candidates:
            primary_candidates.sort(key=lambda x: x[0], reverse=True)
            primary_connection = primary_candidates[0][1]
        else:
            primary_connection = s["sector"].split("&")[0].strip()

        # Construct human-readable relevance reason
        if shared_facts:
            top_labels = []
            for sf in shared_facts:
                lbl = sf["label"]
                if lbl not in top_labels:
                    top_labels.append(lbl)
            reason_summary = (
                f"Matched via {', '.join(top_labels[:3])} while {s['name']} builds {s['one_liner'].rstrip('.').lower()}."
            )
        else:
            reason_summary = (
                f"Strong semantic alignment between your background and {s['name']}'s work in {s['sector']}."
            )

        ranked.append(
            {
                "founder": f,
                "score": total_score,
                "primary_connection": primary_connection,
                "shared_facts": shared_facts[:6],
                "reason_summary": reason_summary,
                "score_breakdown": {
                    "semantic": sem_pts,
                    "alma_mater": alma_pts,
                    "past_company": comp_pts,
                    "skills": skill_pts,
                    "interests": interest_pts,
                    "location_stage": loc_pts,
                },
            }
        )

    ranked.sort(key=lambda r: (r["score"], r["founder"]["email_confidence"]), reverse=True)
    for idx, item in enumerate(ranked, 1):
        item["rank"] = idx

    return ranked, sem_engine
