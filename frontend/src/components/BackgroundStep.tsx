import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Code2,
  Cpu,
  ExternalLink,
  FileText,
  Globe,
  Link2,
  Loader2,
  Plus,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import type { AIConfig, CandidateFacts, CandidateLink, ProfileResponse } from "../types";
import { parseCvUpload, saveProfile } from "../api";
import { useToast } from "./ToastContext";

interface Props {
  profile: ProfileResponse | null;
  loadingProfile?: boolean;
  matchesCount?: number;
  loadingMatches?: boolean;
  aiConfig: AIConfig;
  onOpenAiSettings?: () => void;
  onProfileSaved: (profile: ProfileResponse) => void;
  onProceedToMatches: () => void;
}

const EMPTY_FACTS: CandidateFacts = {
  name: "",
  email: "",
  current_city: "Bengaluru",
  hometown: "",
  target_roles: ["Software Engineer", "Founding Engineer"],
  target_stages: ["Seed", "Series A"],
  education: [],
  past_companies: [],
  certifications: [],
  skills: [],
  projects_orgs: [],
  interests: [],
  links: [],
  outside_work_story: "",
  source_map: {},
};

const STAGES = ["Seed", "Series A", "Series B", "Series C", "Growth"];
const HUB_CITIES = ["Bengaluru", "Mumbai", "Delhi NCR", "Hyderabad", "Pune", "Chennai"];
const ROLE_PRESETS = ["Founding Engineer", "Software Engineer", "AI / ML Engineer", "Product Manager"];

type ChipField =
  | "education"
  | "past_companies"
  | "certifications"
  | "skills"
  | "projects_orgs"
  | "interests"
  | "target_roles";

export function BackgroundStep({
  profile,
  loadingProfile = false,
  matchesCount = 0,
  loadingMatches = false,
  aiConfig,
  onOpenAiSettings,
  onProfileSaved,
  onProceedToMatches,
}: Props) {
  const { showToast } = useToast();
  const [facts, setFacts] = useState<CandidateFacts>(profile?.facts || EMPTY_FACTS);
  const [rawCvText, setRawCvText] = useState<string>(profile?.raw_cv_text || "");
  const [cvFilename, setCvFilename] = useState<string>(profile?.cv_filename || "");
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [justParsed, setJustParsed] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(profile?.ai_notice || null);
  const [openInputKey, setOpenInputKey] = useState<ChipField | null>(null);
  const [newChips, setNewChips] = useState<Record<string, string>>({});
  const [newLinkUrl, setNewLinkUrl] = useState("");
  const [showAddLink, setShowAddLink] = useState(false);
  const readyBannerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (profile) {
      setFacts(profile.facts);
      setRawCvText(profile.raw_cv_text);
      setCvFilename(profile.cv_filename);
      setNotice(profile.ai_notice || null);
      setDirty(false);
    }
  }, [profile]);

  const totalExtractedFacts = useMemo(() => {
    return (
      (facts.education?.length || 0) +
      (facts.past_companies?.length || 0) +
      (facts.skills?.length || 0) +
      (facts.projects_orgs?.length || 0) +
      (facts.certifications?.length || 0) +
      (facts.interests?.length || 0)
    );
  }, [facts]);

  function updateFacts(next: CandidateFacts) {
    setFacts(next);
    setDirty(true);
  }

  async function handleFileUpload(file: File | null, useSample = false) {
    setError(null);
    setNotice(null);
    setUploading(true);
    try {
      const res = await parseCvUpload({
        file: file || undefined,
        use_sample: useSample,
        answers: {
          current_city: facts.current_city,
          hometown: facts.hometown,
          outside_work_story: facts.outside_work_story,
          target_roles: facts.target_roles,
          target_stages: facts.target_stages,
        },
        ai_config: aiConfig,
      });
      setFacts(res.facts);
      setRawCvText(res.raw_cv_text);
      setCvFilename(res.cv_filename);
      setNotice(res.ai_notice || null);
      setDirty(false);
      setJustParsed(true);
      onProfileSaved(res);

      const extractedCount =
        (res.facts.education?.length || 0) +
        (res.facts.past_companies?.length || 0) +
        (res.facts.skills?.length || 0) +
        (res.facts.projects_orgs?.length || 0);
      showToast(
        `CV parsed (${extractedCount} facts, ${res.facts.links?.length || 0} links) — click Find Right Founders!`,
        "success"
      );
      window.setTimeout(() => {
        readyBannerRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }, 60);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to parse CV.";
      setError(msg);
      showToast(msg, "error");
    } finally {
      setUploading(false);
    }
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragActive(false);
    const f = e.dataTransfer.files?.[0];
    if (f) void handleFileUpload(f, false);
  }

  function addChip(field: ChipField, explicitValue?: string) {
    const val = (explicitValue ?? newChips[field] ?? "").trim();
    if (!val) return;
    const currentList = facts[field] || [];
    if (!currentList.includes(val)) {
      updateFacts({
        ...facts,
        [field]: [...currentList, val],
        source_map: { ...facts.source_map, [val]: "From your answers" },
      });
    }
    if (!explicitValue) {
      setNewChips({ ...newChips, [field]: "" });
      setOpenInputKey(null);
    }
  }

  function removeChip(field: ChipField, val: string) {
    updateFacts({
      ...facts,
      [field]: (facts[field] || []).filter((x) => x !== val),
    });
  }

  function toggleStage(stage: string) {
    const exists = facts.target_stages.includes(stage);
    updateFacts({
      ...facts,
      target_stages: exists
        ? facts.target_stages.filter((s) => s !== stage)
        : [...facts.target_stages, stage],
    });
  }

  function addLink() {
    let raw = newLinkUrl.trim();
    if (!raw) return;
    if (!/^https?:\/\//i.test(raw)) raw = `https://${raw}`;
    try {
      const parsed = new URL(raw);
      const host = parsed.hostname.replace(/^www\./, "").toLowerCase();
      const path = parsed.pathname.replace(/\/$/, "");
      let category = "Portfolio & Web";
      if (host.includes("github.com")) category = "GitHub";
      else if (host.includes("linkedin.com")) category = "LinkedIn";
      else if (["leetcode.com", "kaggle.com", "huggingface.co", "codeforces.com"].some((d) => host.includes(d)))
        category = "Coding & ML";
      else if (["medium.com", "substack.com", "dev.to", "arxiv.org", "scholar.google"].some((d) => host.includes(d)))
        category = "Writing & Research";
      else if (host === "x.com" || host === "twitter.com") category = "Social";

      const nextLink: CandidateLink = {
        label: `${host}${path}`,
        url: parsed.toString(),
        category,
      };
      const existing = facts.links || [];
      if (!existing.some((l) => l.url.toLowerCase() === nextLink.url.toLowerCase())) {
        updateFacts({ ...facts, links: [...existing, nextLink] });
      }
      setNewLinkUrl("");
      setShowAddLink(false);
    } catch {
      setError("Please enter a valid URL (e.g. https://github.com/username).");
    }
  }

  function removeLink(url: string) {
    updateFacts({
      ...facts,
      links: (facts.links || []).filter((l) => l.url !== url),
    });
  }

  async function handleSaveAndContinue() {
    if (profile && !dirty) {
      onProceedToMatches();
      return;
    }
    setError(null);
    setSaving(true);
    try {
      const saved = await saveProfile({
        name: facts.name || "Candidate",
        email: facts.email,
        raw_cv_text: rawCvText,
        cv_filename: cvFilename,
        facts,
        ai_config: aiConfig,
      });
      setDirty(false);
      onProfileSaved(saved);
      onProceedToMatches();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not save profile.";
      setError(msg);
      showToast(msg, "error");
    } finally {
      setSaving(false);
    }
  }

  const chipGroups: {
    key: Exclude<ChipField, "target_roles">;
    label: string;
    placeholder: string;
  }[] = [
    { key: "education", label: "Education", placeholder: "e.g. IIT Bombay" },
    { key: "past_companies", label: "Past Companies", placeholder: "e.g. Razorpay" },
    { key: "skills", label: "Skills & Stack", placeholder: "e.g. Python, Go, LLMs" },
    { key: "projects_orgs", label: "Projects & Orgs", placeholder: "e.g. Open Source Club" },
    { key: "certifications", label: "Certifications", placeholder: "e.g. AWS SAA" },
    { key: "interests", label: "Interests", placeholder: "e.g. Chess, Running" },
  ];

  const inputCls =
    "mt-1.5 w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-emerald-500 focus:outline-none dark:border-zinc-800 dark:bg-[#09090B] dark:text-zinc-100 dark:placeholder:text-zinc-500";

  const providerShort =
    aiConfig.provider === "gemini"
      ? `Gemini (${aiConfig.gemini_model})`
      : aiConfig.provider === "ollama"
      ? `Ollama (${aiConfig.ollama_model})`
      : aiConfig.provider === "hf_local"
      ? "Local HF"
      : "Grounded OSS";

  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-24">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
            Step 1 of 4 · Background & Preferences
          </span>
          <h1 className="font-serif-display mt-1 text-3xl tracking-tight text-zinc-950 dark:text-white sm:text-4xl">
            Upload your CV and tell us what you build.
          </h1>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            Proffer extracts verifiable facts from your resume to match you with Indian startup founders.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void handleFileUpload(null, true)}
          disabled={uploading}
          className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-xs font-medium text-zinc-800 transition hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:bg-[#111113] dark:text-zinc-200 dark:hover:bg-zinc-800"
        >
          {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5 text-emerald-500" />}
          Load Sample CV (Aarav Mehta)
        </button>
      </div>

      {/* Instant Post-Parse / Profile-Ready Action Strip (always above the fold) */}
      {(profile || justParsed) && !loadingProfile && (
        <div
          ref={readyBannerRef}
          className={`animate-fade-up flex flex-col justify-between gap-3 rounded-xl border p-4 transition sm:flex-row sm:items-center ${
            justParsed
              ? "border-emerald-500/40 bg-emerald-500/5 dark:border-emerald-500/40 dark:bg-emerald-500/10"
              : "border-zinc-200 bg-white dark:border-zinc-800 dark:bg-[#111113]"
          }`}
        >
          <div className="flex items-start gap-3 sm:items-center">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-500 sm:mt-0" />
            <div>
              <div className="text-sm font-semibold text-zinc-950 dark:text-white">
                {justParsed
                  ? "CV parsed — your grounded profile is ready"
                  : `Active profile: ${facts.name || "Candidate"}`}
              </div>
              <p className="text-xs text-zinc-600 dark:text-zinc-400">
                <strong className="font-semibold text-zinc-900 dark:text-zinc-200">
                  {totalExtractedFacts} facts
                </strong>{" "}
                &{" "}
                <strong className="font-semibold text-zinc-900 dark:text-zinc-200">
                  {facts.links?.length || 0} links
                </strong>{" "}
                extracted
                {cvFilename ? ` from ${cvFilename}` : ""}
                {matchesCount > 0 ? ` · ${matchesCount} ranked founders ready` : ""}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleSaveAndContinue()}
            disabled={saving || uploading}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-zinc-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white"
          >
            {saving || loadingMatches ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            )}
            {dirty ? "Save & Find Right Founders" : "Find Right Founders"}
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {notice && (
        <div className="flex items-start gap-2.5 rounded-lg border border-amber-500/30 bg-amber-500/5 px-4 py-3 text-xs text-amber-900 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
          <span>{notice}</span>
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/5 px-4 py-3 text-xs text-red-800 dark:text-red-200">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Column: Upload Dropzone + Quick Questions */}
        <div className="space-y-5 lg:col-span-5">
          <div
            data-tour="cv-upload"
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={handleDrop}
            className={`rounded-xl border border-dashed p-6 text-center transition ${
              dragActive
                ? "border-emerald-500 bg-emerald-500/5"
                : "border-zinc-300 bg-white hover:border-zinc-400 dark:border-zinc-700 dark:bg-[#111113] dark:hover:border-zinc-600"
            }`}
          >
            <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-lg border border-zinc-200 bg-zinc-50 text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">
              {uploading ? <Loader2 className="h-4 w-4 animate-spin text-emerald-500" /> : <Upload className="h-4 w-4" />}
            </div>
            <p className="mt-3 text-sm font-semibold text-zinc-900 dark:text-white">
              {uploading
                ? "Parsing CV & extracting facts..."
                : cvFilename
                ? `Uploaded: ${cvFilename}`
                : "Drop your resume here"}
            </p>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              PDF, DOCX, TXT, or Markdown · Extracts experience, skills & links
            </p>
            <div className="mt-4 flex justify-center">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-zinc-900 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white">
                <FileText className="h-3.5 w-3.5" />
                {cvFilename ? "Replace CV File" : "Choose CV File"}
                <input
                  type="file"
                  accept=".pdf,.docx,.txt,.md"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleFileUpload(f, false);
                  }}
                />
              </label>
            </div>
          </div>

          {/* Quick Questions */}
          <div className="space-y-4 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-[#111113]">
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-white">
              Your target & context
            </h2>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Full name
                </label>
                <input
                  value={facts.name}
                  onChange={(e) => updateFacts({ ...facts, name: e.target.value })}
                  placeholder="e.g. Aarav Mehta"
                  className={inputCls}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Your email (for test sends)
                </label>
                <input
                  value={facts.email}
                  onChange={(e) => updateFacts({ ...facts, email: e.target.value })}
                  placeholder="you@example.com"
                  className={inputCls}
                />
              </div>
            </div>

            <div className="space-y-2">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    Current city
                  </label>
                  <input
                    value={facts.current_city}
                    onChange={(e) => updateFacts({ ...facts, current_city: e.target.value })}
                    placeholder="Bengaluru / Mumbai / Delhi NCR"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    Hometown
                  </label>
                  <input
                    value={facts.hometown}
                    onChange={(e) => updateFacts({ ...facts, hometown: e.target.value })}
                    placeholder="e.g. Pune / Jaipur"
                    className={inputCls}
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {HUB_CITIES.map((hub) => {
                  const active = facts.current_city.toLowerCase() === hub.toLowerCase();
                  return (
                    <button
                      key={hub}
                      type="button"
                      onClick={() => updateFacts({ ...facts, current_city: hub })}
                      className={`rounded-md border px-2 py-0.5 text-[11px] font-medium transition ${
                        active
                          ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                          : "border-zinc-200 bg-zinc-50 text-zinc-600 hover:border-zinc-300 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
                      }`}
                    >
                      {hub}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Target Roles */}
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Target roles
              </label>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {ROLE_PRESETS.map((role) => {
                  const active = (facts.target_roles || []).includes(role);
                  return (
                    <button
                      key={role}
                      type="button"
                      onClick={() =>
                        active ? removeChip("target_roles", role) : addChip("target_roles", role)
                      }
                      className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition ${
                        active
                          ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                          : "border-zinc-200 bg-white text-zinc-600 hover:border-zinc-300 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
                      }`}
                    >
                      {active ? "✓ " : "+ "}
                      {role}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Preferred startup stages
              </label>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {STAGES.map((st) => {
                  const active = facts.target_stages.includes(st);
                  return (
                    <button
                      key={st}
                      type="button"
                      onClick={() => toggleStage(st)}
                      className={`rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                        active
                          ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                          : "border-zinc-200 bg-white text-zinc-600 hover:border-zinc-300 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
                      }`}
                    >
                      {st}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                What do you build or spend time on outside work?
              </label>
              <textarea
                rows={3}
                value={facts.outside_work_story}
                onChange={(e) => updateFacts({ ...facts, outside_work_story: e.target.value })}
                placeholder="e.g. Building open-source AI agents, running half-marathons in Cubbon Park, playing blitz chess..."
                className={inputCls}
              />
            </div>
          </div>
        </div>

        {/* Right Column: What Proffer Read */}
        <div className="space-y-4 lg:col-span-7">
          <div className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-[#111113]">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 pb-3.5 dark:border-zinc-800">
              <div>
                <h2 className="text-sm font-semibold text-zinc-900 dark:text-white">
                  What Proffer read
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Verifiable facts used for matching. Green border = added from your answers; neutral = parsed from CV.
                </p>
              </div>
              <div className="flex items-center gap-2">
                {onOpenAiSettings && (
                  <button
                    type="button"
                    onClick={onOpenAiSettings}
                    className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-[11px] font-medium text-zinc-700 hover:border-zinc-300 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300"
                  >
                    <Cpu className="h-3 w-3 text-emerald-500" />
                    {providerShort}
                  </button>
                )}
                <span className="rounded-md bg-emerald-500/10 px-2 py-1 font-mono-code text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                  {totalExtractedFacts} facts
                </span>
              </div>
            </div>

            {/* 2-Col Fact Cards */}
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {chipGroups.map((g) => {
                const items = facts[g.key] || [];
                const isAdding = openInputKey === g.key;
                return (
                  <div
                    key={g.key}
                    className="flex flex-col justify-between rounded-lg border border-zinc-200 bg-zinc-50/50 p-3.5 dark:border-zinc-800 dark:bg-[#09090B]"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                          {g.label}
                        </span>
                        <button
                          type="button"
                          onClick={() => setOpenInputKey(isAdding ? null : g.key)}
                          className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px] font-medium text-emerald-600 hover:bg-emerald-500/10 dark:text-emerald-400"
                        >
                          <Plus className="h-3 w-3" />
                          Add
                        </button>
                      </div>

                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {items.map((item) => {
                          const src = facts.source_map[item] || "From CV";
                          return (
                            <span
                              key={item}
                              title={src}
                              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium ${
                                src === "From your answers"
                                  ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300"
                                  : "border-zinc-200 bg-white text-zinc-800 dark:border-zinc-800 dark:bg-[#141417] dark:text-zinc-200"
                              }`}
                            >
                              {item}
                              <button
                                type="button"
                                onClick={() => removeChip(g.key, item)}
                                className="ml-0.5 rounded text-zinc-400 hover:text-zinc-700 dark:hover:text-white"
                                aria-label={`Remove ${item}`}
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </span>
                          );
                        })}
                        {items.length === 0 && !isAdding && (
                          <span className="text-xs italic text-zinc-400 dark:text-zinc-600">
                            None yet
                          </span>
                        )}
                      </div>
                    </div>

                    {isAdding && (
                      <div className="mt-2.5 flex gap-1.5">
                        <input
                          autoFocus
                          value={newChips[g.key] || ""}
                          onChange={(e) => setNewChips({ ...newChips, [g.key]: e.target.value })}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              addChip(g.key);
                            } else if (e.key === "Escape") {
                              setOpenInputKey(null);
                            }
                          }}
                          placeholder={g.placeholder}
                          className="w-full rounded-md border border-zinc-300 bg-white px-2.5 py-1 text-xs text-zinc-900 focus:border-emerald-500 focus:outline-none dark:border-zinc-700 dark:bg-[#141417] dark:text-zinc-100"
                        />
                        <button
                          type="button"
                          onClick={() => addChip(g.key)}
                          className="rounded-md bg-zinc-900 px-2.5 py-1 text-xs font-medium text-white dark:bg-zinc-100 dark:text-zinc-950"
                        >
                          Add
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Structured Links & Profiles */}
            <div className="mt-4 space-y-2.5 rounded-lg border border-zinc-200 bg-zinc-50/50 p-3.5 dark:border-zinc-800 dark:bg-[#09090B]">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                  <Link2 className="h-3.5 w-3.5 text-emerald-500" />
                  Links & Profiles ({(facts.links || []).length})
                </span>
                <button
                  type="button"
                  onClick={() => setShowAddLink((v) => !v)}
                  className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px] font-medium text-emerald-600 hover:bg-emerald-500/10 dark:text-emerald-400"
                >
                  <Plus className="h-3 w-3" />
                  Add Link
                </button>
              </div>

              {(facts.links || []).length > 0 ? (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {(facts.links || []).map((lnk) => (
                    <div
                      key={lnk.url}
                      className="flex items-center justify-between gap-2 rounded-lg border border-zinc-200 bg-white px-3 py-2 dark:border-zinc-800 dark:bg-[#141417]"
                    >
                      <div className="min-w-0 flex-1">
                        <span className="inline-flex items-center gap-1 rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                          {lnk.category === "GitHub" || lnk.category === "Coding & ML" ? (
                            <Code2 className="h-2.5 w-2.5" />
                          ) : (
                            <Globe className="h-2.5 w-2.5" />
                          )}
                          {lnk.category}
                        </span>
                        <a
                          href={lnk.url}
                          target="_blank"
                          rel="noreferrer"
                          title={lnk.url}
                          className="mt-1 flex items-center gap-1 truncate font-mono-code text-[11px] font-medium text-emerald-700 hover:underline dark:text-emerald-400"
                        >
                          <span className="truncate">{lnk.label}</span>
                          <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                        </a>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeLink(lnk.url)}
                        className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-white"
                        title="Remove link"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs italic text-zinc-400 dark:text-zinc-600">
                  No GitHub, LinkedIn, or portfolio links detected yet.
                </p>
              )}

              {showAddLink && (
                <div className="flex gap-1.5 pt-1">
                  <input
                    autoFocus
                    value={newLinkUrl}
                    onChange={(e) => setNewLinkUrl(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addLink();
                      } else if (e.key === "Escape") {
                        setShowAddLink(false);
                      }
                    }}
                    placeholder="https://github.com/username"
                    className="w-full rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-xs text-zinc-900 focus:border-emerald-500 focus:outline-none dark:border-zinc-700 dark:bg-[#141417] dark:text-zinc-100"
                  />
                  <button
                    type="button"
                    onClick={addLink}
                    className="rounded-md bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white dark:bg-zinc-100 dark:text-zinc-950"
                  >
                    Add
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Sticky Bottom Action Bar */}
      <div className="sticky bottom-4 z-20 mx-auto max-w-6xl">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-white/95 px-5 py-3 shadow-lg backdrop-blur-sm dark:border-zinc-800 dark:bg-[#111113]/95">
          <div className="flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-400">
            <span
              className={`h-2 w-2 rounded-full ${
                dirty ? "bg-amber-500" : profile ? "bg-emerald-500" : "bg-zinc-400"
              }`}
            />
            {dirty
              ? "Unsaved edits — click to save & re-rank founders"
              : profile
              ? `Ready to explore ${matchesCount || "ranked"} Indian startup founders`
              : "Fill in your background or upload a CV to rank founders"}
          </div>
          <button
            type="button"
            onClick={() => void handleSaveAndContinue()}
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-lg bg-zinc-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white"
          >
            {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {dirty || !profile ? "Save & Find Right Founders" : "Find Right Founders"}
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
