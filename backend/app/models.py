"""Pydantic schemas for requests, responses, and structured AI outputs."""

from __future__ import annotations

from typing import Any, Literal
from pydantic import BaseModel, Field


AIProviderType = Literal["grounded_oss", "ollama", "gemini", "hf_local"]
ToneType = Literal["concise_direct", "warm_alumni", "builder_pitch"]
OutreachStatusType = Literal[
    "drafted",
    "sent_test",
    "followup_due",
    "replied",
    "meeting_booked",
    "archived",
]
DeliveryModeType = Literal["local_outbox", "ethereal", "custom_smtp"]


class AIConfig(BaseModel):
    provider: AIProviderType = "grounded_oss"
    ollama_url: str = "http://localhost:11434"
    ollama_model: str = "llama3.2:3b"
    gemini_api_key: str | None = None
    gemini_model: str = "gemini-2.5-flash"
    hf_model: str = "Qwen/Qwen2.5-0.5B-Instruct"
    fallback_to_grounded: bool = True


class FactItem(BaseModel):
    value: str
    source: Literal["From CV", "From your answers"] = "From CV"


class CandidateLink(BaseModel):
    label: str
    url: str
    category: str = "Portfolio & Web"


class CandidateFacts(BaseModel):
    name: str = ""
    email: str = ""
    current_city: str = ""
    hometown: str = ""
    target_roles: list[str] = Field(default_factory=list)
    target_stages: list[str] = Field(default_factory=list)
    education: list[str] = Field(default_factory=list)
    past_companies: list[str] = Field(default_factory=list)
    certifications: list[str] = Field(default_factory=list)
    skills: list[str] = Field(default_factory=list)
    projects_orgs: list[str] = Field(default_factory=list)
    interests: list[str] = Field(default_factory=list)
    links: list[CandidateLink] = Field(default_factory=list)
    outside_work_story: str = ""
    source_map: dict[str, str] = Field(default_factory=dict)


class ProfileSaveRequest(BaseModel):
    name: str = ""
    email: str = ""
    raw_cv_text: str = ""
    cv_filename: str = ""
    facts: CandidateFacts
    ai_config: AIConfig | None = None


class ProfileResponse(BaseModel):
    id: int
    name: str
    email: str
    cv_filename: str
    raw_cv_text: str
    facts: CandidateFacts
    updated_at: str
    ai_notice: str | None = None


class EmailGenerateRequest(BaseModel):
    profile_id: int
    founder_ids: list[str]
    tone: ToneType = "concise_direct"
    ai_config: AIConfig = Field(default_factory=AIConfig)


class EmailDraftPayload(BaseModel):
    subject: str = Field(min_length=5, max_length=180)
    body: str = Field(min_length=30, max_length=2500)


class SendTestEmailRequest(BaseModel):
    profile_id: int
    founder_id: str
    subject: str = Field(min_length=3, max_length=200)
    body: str = Field(min_length=10, max_length=5000)
    attach_cv: bool = True
    delivery_mode: DeliveryModeType = "local_outbox"
    test_recipient_email: str | None = None
    smtp_host: str | None = None
    smtp_port: int = 587
    smtp_username: str | None = None
    smtp_password: str | None = None


class OutreachUpdateRequest(BaseModel):
    status: OutreachStatusType | None = None
    notes: str | None = None
    subject: str | None = None
    body: str | None = None


class AITestRequest(BaseModel):
    ai_config: AIConfig


class AIStatusResponse(BaseModel):
    provider: AIProviderType
    ok: bool
    latency_ms: int
    message: str
    error_kind: str | None = None
    available_models: list[str] = Field(default_factory=list)
    details: dict[str, Any] = Field(default_factory=dict)
