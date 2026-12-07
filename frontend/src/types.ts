export type AIProviderType = "grounded_oss" | "ollama" | "gemini" | "hf_local";
export type ToneType = "concise_direct" | "warm_alumni" | "builder_pitch";
export type OutreachStatusType =
  | "drafted"
  | "sent_test"
  | "followup_due"
  | "replied"
  | "meeting_booked"
  | "archived";
export type DeliveryModeType = "local_outbox" | "ethereal" | "custom_smtp";

export interface AIConfig {
  provider: AIProviderType;
  ollama_url: string;
  ollama_model: string;
  gemini_api_key: string;
  gemini_model: string;
  hf_model: string;
  fallback_to_grounded: boolean;
}

export interface AIStatusResponse {
  provider: AIProviderType;
  ok: boolean;
  latency_ms: number;
  message: string;
  error_kind?: string | null;
  available_models: string[];
  details: Record<string, unknown>;
}

export interface CandidateLink {
  label: string;
  url: string;
  category: string;
}

export interface CandidateFacts {
  name: string;
  email: string;
  current_city: string;
  hometown: string;
  target_roles: string[];
  target_stages: string[];
  education: string[];
  past_companies: string[];
  certifications: string[];
  skills: string[];
  projects_orgs: string[];
  interests: string[];
  links: CandidateLink[];
  outside_work_story: string;
  source_map: Record<string, string>;
}

export interface ProfileResponse {
  id: number;
  name: string;
  email: string;
  cv_filename: string;
  raw_cv_text: string;
  facts: CandidateFacts;
  updated_at: string;
  ai_notice?: string | null;
}

export interface EducationEntry {
  school: string;
  degree: string;
  field: string;
  grad_year?: number;
}

export interface PastCompanyEntry {
  company: string;
  role: string;
  period?: string;
}

export interface DomainVerification {
  domain: string;
  has_mx: boolean;
  mx_records: string[];
  mail_provider: string;
  has_spf: boolean;
  has_dmarc: boolean;
  smtp_probe_status: string;
  checked_at: string;
}

export interface Startup {
  id: string;
  name: string;
  domain: string;
  website: string;
  hq_city: string;
  stage: string;
  sector: string;
  founded_year?: number;
  one_liner: string;
  thesis_tags: string[];
  hiring_focus: string[];
  source_notes: string;
  source_type?: string;
  source_urls?: string[];
  harvested_at?: string;
  verification: DomainVerification;
  web_enrichment?: Record<string, unknown>;
}

export interface Founder {
  id: string;
  startup_id: string;
  name: string;
  role: string;
  city: string;
  bio: string;
  education: EducationEntry[];
  past_companies: PastCompanyEntry[];
  skills: string[];
  interests: string[];
  email_pattern: string;
  primary_email: string;
  candidate_emails: { pattern: string; email: string }[];
  email_verification_status: string;
  email_confidence: number;
  startup: Startup;
}

export interface SharedFact {
  category: string;
  user_fact: string;
  founder_fact: string;
  label: string;
}

export interface MatchItem {
  rank: number;
  founder: Founder;
  score: number;
  primary_connection: string;
  shared_facts: SharedFact[];
  reason_summary: string;
  score_breakdown: {
    semantic: number;
    alma_mater: number;
    past_company: number;
    skills: number;
    interests: number;
    location_stage: number;
  };
}

export interface MatchesResponse {
  profile_id: number;
  semantic_engine: string;
  total_founders: number;
  filtered_count: number;
  matches: MatchItem[];
}

export interface ProvenanceClaim {
  claim: string;
  user_fact: string;
  founder_fact: string;
}

export interface EmailDraft {
  founder_id: string;
  founder: Founder;
  match: {
    score: number;
    primary_connection: string;
    shared_facts: SharedFact[];
    reason_summary: string;
  };
  subject: string;
  body: string;
  provenance: ProvenanceClaim[];
  provider_used: string;
  used_fallback: boolean;
  ai_notice?: string | null;
  error_kind?: string | null;
}

export interface OutreachItem {
  id: number;
  profile_id: number;
  founder_id: string;
  startup_id: string;
  founder_name: string;
  founder_role: string;
  primary_email: string;
  startup_name: string;
  hq_city: string;
  stage: string;
  sector: string;
  subject: string;
  body: string;
  attach_cv: boolean;
  status: OutreachStatusType;
  delivery_mode: DeliveryModeType;
  delivery_info: Record<string, unknown>;
  notes: string;
  sent_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface StatsResponse {
  total_startups: number;
  total_founders: number;
  mx_verified_startups: number;
  spf_verified_startups: number;
  dmarc_verified_startups: number;
  mail_providers: Record<string, number>;
  sectors: Record<string, number>;
  cities: Record<string, number>;
  cost_per_1000_founders: {
    open_source_diy_usd: number;
    hybrid_diy_plus_vps_smtp_usd: number;
    commercial_saas_benchmark_usd: number;
    notes: string;
  };
}
