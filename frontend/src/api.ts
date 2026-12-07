import type {
  AIConfig,
  AIStatusResponse,
  CandidateFacts,
  DeliveryModeType,
  EmailDraft,
  MatchesResponse,
  OutreachItem,
  OutreachStatusType,
  ProfileResponse,
  Startup,
  StatsResponse,
  ToneType,
} from "./types";

export const API_BASE = (import.meta.env.VITE_API_BASE_URL || "").replace(/\/$/, "");

export function apiUrl(path: string): string {
  return `${API_BASE}${path}`;
}

type LoadingListener = (activeCount: number) => void;
const loadingListeners = new Set<LoadingListener>();
let activeRequests = 0;

function notifyLoading() {
  for (const listener of loadingListeners) {
    listener(activeRequests);
  }
}

export function subscribeLoading(listener: LoadingListener): () => void {
  loadingListeners.add(listener);
  listener(activeRequests);
  return () => {
    loadingListeners.delete(listener);
  };
}

async function trackedFetch(url: string, options?: RequestInit): Promise<Response> {
  activeRequests += 1;
  notifyLoading();
  try {
    return await fetch(apiUrl(url), options);
  } finally {
    activeRequests = Math.max(0, activeRequests - 1);
    notifyLoading();
  }
}

async function reqJson<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await trackedFetch(url, options);
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      if (body?.detail) msg = String(body.detail);
    } catch {
      // ignore non-json error body
    }
    throw new Error(msg);
  }
  return (await res.json()) as T;
}

export async function getHealth(): Promise<{ ok: boolean; safe_test_mode: boolean; sample_cv_available: boolean }> {
  return reqJson("/api/health");
}

export async function testAIProvider(ai_config: AIConfig): Promise<AIStatusResponse> {
  return reqJson("/api/ai/test", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ai_config }),
  });
}

export async function parseCvUpload(params: {
  file?: File;
  use_sample?: boolean;
  answers?: Record<string, unknown>;
  ai_config?: AIConfig;
}): Promise<ProfileResponse> {
  const fd = new FormData();
  if (params.file) fd.append("file", params.file);
  fd.append("use_sample", String(Boolean(params.use_sample)));
  fd.append("answers_json", JSON.stringify(params.answers || {}));
  fd.append("ai_config_json", JSON.stringify(params.ai_config || {}));
  return reqJson("/api/profile/parse-cv", {
    method: "POST",
    body: fd,
  });
}

export async function saveProfile(payload: {
  name: string;
  email: string;
  raw_cv_text: string;
  cv_filename: string;
  facts: CandidateFacts;
  ai_config?: AIConfig;
}): Promise<ProfileResponse> {
  return reqJson("/api/profile", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export async function getLatestProfile(): Promise<ProfileResponse | null> {
  return reqJson("/api/profile/latest");
}

export async function getMatches(params: {
  profile_id: number;
  sector?: string;
  stage?: string;
  city?: string;
  q?: string;
  min_score?: number;
}): Promise<MatchesResponse> {
  const qs = new URLSearchParams();
  qs.set("profile_id", String(params.profile_id));
  if (params.sector && params.sector !== "all") qs.set("sector", params.sector);
  if (params.stage && params.stage !== "all") qs.set("stage", params.stage);
  if (params.city && params.city !== "all") qs.set("city", params.city);
  if (params.q) qs.set("q", params.q);
  if (params.min_score && params.min_score > 0) qs.set("min_score", String(params.min_score));
  return reqJson(`/api/matches?${qs.toString()}`);
}

export async function verifyFounderLive(founderId: string, smtpProbe = true): Promise<Record<string, unknown>> {
  return reqJson(`/api/founders/${encodeURIComponent(founderId)}/verify-email?smtp_probe=${smtpProbe}`, {
    method: "POST",
  });
}

export async function generateEmails(payload: {
  profile_id: number;
  founder_ids: string[];
  tone: ToneType;
  ai_config: AIConfig;
}): Promise<{ drafts: EmailDraft[]; notices: string[] }> {
  return reqJson("/api/emails/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export async function sendTestEmail(payload: {
  profile_id: number;
  founder_id: string;
  subject: string;
  body: string;
  attach_cv: boolean;
  delivery_mode: DeliveryModeType;
  test_recipient_email?: string;
  smtp_host?: string;
  smtp_port?: number;
  smtp_username?: string;
  smtp_password?: string;
}): Promise<{ outreach_id: number; status: string; delivery: Record<string, unknown> }> {
  return reqJson("/api/emails/send-test", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export async function listOutreach(profileId?: number): Promise<{ items: OutreachItem[] }> {
  const qs = profileId ? `?profile_id=${profileId}` : "";
  return reqJson(`/api/outreach${qs}`);
}

export async function updateOutreach(
  outreachId: number,
  payload: { status?: OutreachStatusType; notes?: string; subject?: string; body?: string }
): Promise<{ ok: boolean }> {
  return reqJson(`/api/outreach/${outreachId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export async function getStartups(): Promise<{ count: number; startups: (Startup & { founders: Record<string, unknown>[] })[] }> {
  return reqJson("/api/startups");
}

export async function getStats(): Promise<StatsResponse> {
  return reqJson("/api/stats");
}
