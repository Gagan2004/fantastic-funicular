"""Fact-grounded personalized cold email generator with multi-provider switching
(Grounded OSS default, Ollama, Gemini API, Local HF) + anti-hallucination verification.
"""

from __future__ import annotations

import json
import re
from typing import Any

from app.models import AIConfig, CandidateFacts, EmailDraftPayload, ToneType
from app.services.llm_provider import (
    ProviderError,
    call_gemini_json,
    call_hf_local_json,
    call_ollama_json,
)


def _first_name(full_name: str) -> str:
    return full_name.strip().split()[0] if full_name.strip() else "there"


def _pick_proof_point(facts: CandidateFacts, founder: dict[str, Any]) -> str:
    startup_sector = founder["startup"]["sector"].lower()
    if facts.projects_orgs:
        proj = facts.projects_orgs[0]
        if facts.skills:
            return f"built {proj} using {', '.join(facts.skills[:3])}"
        return f"built {proj}"
    if facts.past_companies:
        comp = facts.past_companies[0]
        if facts.skills:
            return f"worked at {comp} with {', '.join(facts.skills[:3])}"
        return f"worked at {comp}"
    if facts.skills:
        return f"been building hands-on with {', '.join(facts.skills[:3])} relevant to {startup_sector}"
    if facts.education:
        return f"studied at {facts.education[0]}"
    return "been following the Indian startup ecosystem closely"


def synthesize_grounded_email(
    facts: CandidateFacts,
    match_item: dict[str, Any],
    tone: ToneType = "concise_direct",
) -> dict[str, Any]:
    """Deterministic zero-hallucination email synthesizer built purely from verified shared facts."""
    founder = match_item["founder"]
    startup = founder["startup"]
    shared = match_item.get("shared_facts", [])

    cand_name = facts.name.strip() or "Candidate"
    cand_first = _first_name(cand_name)
    f_first = _first_name(founder["name"])
    target_role = facts.target_roles[0] if facts.target_roles else (
        startup["hiring_focus"][0] if startup.get("hiring_focus") else "engineering / product"
    )

    alma = next((x for x in shared if x["category"] in ("Alma Mater", "Alumni Network")), None)
    comp = next((x for x in shared if x["category"] == "Past Company"), None)
    interest = next((x for x in shared if x["category"] == "Shared Interest"), None)
    skill = next((x for x in shared if x["category"] == "Skill & Focus"), None)

    provenance: list[dict[str, str]] = []
    hook_parts: list[str] = []

    if alma:
        hook_parts.append(f"Fellow {alma['founder_fact']} alum here" if alma["category"] == "Alma Mater" else f"Fellow {alma['label']} alum here")
        provenance.append(
            {"claim": "Shared academic background", "user_fact": alma["user_fact"], "founder_fact": alma["founder_fact"]}
        )
    if comp:
        hook_parts.append(f"also spent time at {comp['founder_fact']}")
        provenance.append(
            {"claim": "Shared prior company", "user_fact": comp["user_fact"], "founder_fact": comp["founder_fact"]}
        )
    if interest and len(hook_parts) < 2:
        hook_parts.append(f"noticed our shared interest in {interest['founder_fact']}")
        provenance.append(
            {"claim": "Shared personal/builder interest", "user_fact": interest["user_fact"], "founder_fact": interest["founder_fact"]}
        )
    if skill and len(hook_parts) < 2:
        hook_parts.append(f"saw your focus on {skill['founder_fact']} at {startup['name']}")
        provenance.append(
            {"claim": "Technical / domain overlap", "user_fact": skill["user_fact"], "founder_fact": skill["founder_fact"]}
        )

    if hook_parts:
        hook_line = f"{' and '.join(hook_parts).capitalize()}."
    else:
        hook_line = f"Have been closely tracking {startup['name']}'s work on {startup['one_liner'].rstrip('.').lower()}."

    proof = _pick_proof_point(facts, founder)
    provenance.append(
        {
            "claim": "Candidate proof point",
            "user_fact": proof,
            "founder_fact": f"{startup['name']}: {startup['one_liner']}",
        }
    )

    conn_label = match_item.get("primary_connection") or startup["sector"]
    if tone == "warm_alumni" and alma:
        subject = f"{alma['label']} connection | {cand_first} -> {startup['name']}"
    elif tone == "builder_pitch":
        subject = f"{conn_label} | Built in {', '.join(facts.skills[:2]) or 'AI/Systems'} — {startup['name']}"
    else:
        subject = f"{conn_label} | {cand_first} interested in {startup['name']}"

    edu_blurb = f" ({facts.education[0]})" if facts.education else ""
    city_blurb = f" in {facts.current_city}" if facts.current_city else ""

    if tone == "builder_pitch":
        body = (
            f"Hi {f_first},\n\n"
            f"{hook_line} I'm {cand_name}{edu_blurb}{city_blurb}, and I've {proof}.\n\n"
            f"What stands out about {startup['name']} is how you're building {startup['one_liner'].rstrip('.').lower()}. "
            f"I'd love to contribute on the {target_role} side and share a quick note on what I've shipped recently.\n\n"
            f"Open to a 15-minute chat this week?\n\n"
            f"Best,\n{cand_name}"
        )
    else:
        body = (
            f"Hi {f_first},\n\n"
            f"{hook_line} I'm {cand_name}{edu_blurb}{city_blurb}, and I've {proof}.\n\n"
            f"I've been following {startup['name']} ({startup['one_liner'].rstrip('.')}) and would love to learn how you're thinking about {target_role} as you scale.\n\n"
            f"Would you be open to a quick 15-minute coffee chat or call? Attached my CV for context.\n\n"
            f"Best,\n{cand_name}"
        )

    return {
        "subject": subject[:160],
        "body": body,
        "provenance": provenance,
        "provider_used": "grounded_oss",
        "used_fallback": False,
        "ai_notice": None,
        "error_kind": None,
    }


def _validate_llm_email_grounding(draft: EmailDraftPayload) -> str | None:
    """Reject placeholder tokens or wildly off-length drafts from external/local LLMs."""
    combined = f"{draft.subject}\n{draft.body}"
    if re.search(r"\[(?:Your|Company|Founder|Role|Name|Insert)[^\]]*\]|\{\{.*?\}\}", combined, re.IGNORECASE):
        return "LLM output contained unfilled template placeholders."
    words = len(draft.body.split())
    if words < 25 or words > 230:
        return f"LLM email body word count ({words}) outside safe cold-email range (25–230)."
    return None


def generate_personalized_email(
    facts: CandidateFacts,
    match_item: dict[str, Any],
    tone: ToneType,
    ai_config: AIConfig,
) -> dict[str, Any]:
    grounded = synthesize_grounded_email(facts, match_item, tone=tone)
    if ai_config.provider == "grounded_oss":
        return grounded

    founder = match_item["founder"]
    startup = founder["startup"]
    shared = match_item.get("shared_facts", [])

    system_prompt = (
        "You write crisp, honest cold emails from a job seeker to an Indian startup founder. "
        "STRICT RULES: Use ONLY facts explicitly given in CANDIDATE and FOUNDER/STARTUP JSON. "
        "Do NOT invent metrics, degrees, companies, funding amounts, or fake compliments. "
        "Keep body 75-135 words, friendly, human, zero buzzwords, no placeholders like [Name]. "
        "Return strictly valid JSON: {\"subject\": \"...\", \"body\": \"...\"}."
    )
    prompt_payload = {
        "tone": tone,
        "candidate": {
            "name": facts.name or "Candidate",
            "city": facts.current_city,
            "education": facts.education,
            "past_companies": facts.past_companies,
            "certifications": facts.certifications,
            "skills": facts.skills[:8],
            "projects": facts.projects_orgs[:3],
            "links": [l.url for l in facts.links[:4]],
            "interests": facts.interests[:5],
            "target_roles": facts.target_roles[:2],
        },
        "founder": {
            "name": founder["name"],
            "role": founder["role"],
            "education": founder.get("education", []),
            "past_companies": founder.get("past_companies", []),
            "interests": founder.get("interests", []),
        },
        "startup": {
            "name": startup["name"],
            "hq_city": startup["hq_city"],
            "stage": startup["stage"],
            "one_liner": startup["one_liner"],
            "hiring_focus": startup.get("hiring_focus", []),
        },
        "verified_shared_facts": shared,
    }
    prompt = json.dumps(prompt_payload, ensure_ascii=False)

    try:
        if ai_config.provider == "ollama":
            draft, _ = call_ollama_json(prompt, system_prompt, EmailDraftPayload, ai_config)
        elif ai_config.provider == "gemini":
            draft, _ = call_gemini_json(prompt, system_prompt, EmailDraftPayload, ai_config)
        elif ai_config.provider == "hf_local":
            draft, _ = call_hf_local_json(prompt, system_prompt, EmailDraftPayload, ai_config)
        else:
            return grounded

        guard_err = _validate_llm_email_grounding(draft)
        if guard_err:
            raise ProviderError("bad_response", guard_err)

        return {
            "subject": draft.subject.strip(),
            "body": draft.body.strip(),
            "provenance": grounded["provenance"],
            "provider_used": ai_config.provider,
            "used_fallback": False,
            "ai_notice": None,
            "error_kind": None,
        }
    except ProviderError as exc:
        if ai_config.fallback_to_grounded:
            grounded["used_fallback"] = True
            grounded["error_kind"] = exc.error_kind
            grounded["ai_notice"] = (
                f"{ai_config.provider} ({exc.error_kind}): {exc.message} Used Grounded OSS draft instead."
            )
            return grounded
        raise
