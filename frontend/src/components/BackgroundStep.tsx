import { useEffect, useState, type DragEvent } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Code2,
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

interface Props {
  profile: ProfileResponse | null;
  aiConfig: AIConfig;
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

export function BackgroundStep({ profile, aiConfig, onProfileSaved, onProceedToMatches }: Props) {
  const [facts, setFacts] = useState<CandidateFacts>(profile?.facts || EMPTY_FACTS);
  const [rawCvText, setRawCvText] = useState<string>(profile?.raw_cv_text || "");
  const [cvFilename, setCvFilename] = useState<string>(profile?.cv_filename || "");
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(profile?.ai_notice || null);
  const [newChips, setNewChips] = useState<Record<string, string>>({});
  const [newLinkUrl, setNewLinkUrl] = useState("");

  useEffect(() => {
    if (profile) {
      setFacts(profile.facts);
      setRawCvText(profile.raw_cv_text);
      setCvFilename(profile.cv_filename);
      setNotice(profile.ai_notice || null);
    }
  }, [profile]);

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
      onProfileSaved(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to parse CV.");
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

  function addChip(
    field:
      | "education"
      | "past_companies"
      | "certifications"
      | "skills"
      | "projects_orgs"
      | "interests"
      | "target_roles"
  ) {
    const val = (newChips[field] || "").trim();
    if (!val) return;
    const currentList = facts[field] || [];
    if (!currentList.includes(val)) {
      setFacts({
        ...facts,
        [field]: [...currentList, val],
        source_map: { ...facts.source_map, [val]: "From your answers" },
      });
    }
    setNewChips({ ...newChips, [field]: "" });
  }

  function removeChip(
    field:
      | "education"
      | "past_companies"
      | "certifications"
      | "skills"
      | "projects_orgs"
      | "interests"
      | "target_roles",
    val: string
  ) {
    setFacts({
      ...facts,
      [field]: (facts[field] || []).filter((x) => x !== val),
    });
  }

  function toggleStage(stage: string) {
    const exists = facts.target_stages.includes(stage);
    setFacts({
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
        setFacts({ ...facts, links: [...existing, nextLink] });
      }
      setNewLinkUrl("");
    } catch {
      setError("Please enter a valid URL (e.g. https://github.com/username).");
    }
  }

  function removeLink(url: string) {
    setFacts({
      ...facts,
      links: (facts.links || []).filter((l) => l.url !== url),
    });
  }

  function linkBadgeStyle(category: string): string {
    switch (category) {
      case "GitHub":
        return "bg-neutral-900 text-white";
      case "LinkedIn":
        return "bg-sky-50 text-sky-800 border border-sky-200";
      case "Coding & ML":
        return "bg-amber-50 text-amber-800 border border-amber-200";
      case "Writing & Research":
        return "bg-purple-50 text-purple-800 border border-purple-200";
      default:
        return "bg-emerald-50 text-emerald-800 border border-emerald-200";
    }
  }

  async function handleSaveAndContinue() {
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
      onProfileSaved(saved);
      onProceedToMatches();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save profile.");
    } finally {
      setSaving(false);
    }
  }

  const chipGroups: {
    key: "education" | "past_companies" | "certifications" | "skills" | "projects_orgs" | "interests";
    label: string;
    placeholder: string;
  }[] = [
    { key: "education", label: "Education", placeholder: "Add college (e.g. IIT Bombay)" },
    { key: "past_companies", label: "Past Companies", placeholder: "Add employer (e.g. Razorpay)" },
    { key: "certifications", label: "Certifications", placeholder: "Add cert (e.g. Google Cloud Associate)" },
    { key: "skills", label: "Skills & Tech Stack", placeholder: "Add skill (e.g. Python, UPI, LLMs)" },
    { key: "projects_orgs", label: "Projects & Orgs", placeholder: "Add project or club" },
    { key: "interests", label: "Interests & Activities", placeholder: "Add interest (e.g. Open Source, Running)" },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-neutral-200 bg-white px-2.5 py-0.5 text-[11px] font-medium text-neutral-600">
            Step 1 of 4 · Add your background
          </span>
          <h1 className="font-serif-display mt-2 text-3xl tracking-tight text-neutral-900 sm:text-4xl">
            Upload your CV and tell us what you build.
          </h1>
          <p className="mt-1 text-sm text-neutral-600">
            Proffer extracts verifiable facts from your resume and answers to match you with Indian startup founders.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void handleFileUpload(null, true)}
          disabled={uploading}
          className="inline-flex shrink-0 items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100 disabled:opacity-50"
        >
          {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
          Load Sample CV (Aarav Mehta)
        </button>
      </div>

      {notice && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <span>{notice}</span>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">{error}</div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Upload + Mapped-style short answers */}
        <div className="space-y-5 lg:col-span-6">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={handleDrop}
            className={`rounded-2xl border-2 border-dashed p-6 text-center transition ${
              dragActive
                ? "border-indigo-500 bg-indigo-50/50"
                : "border-neutral-300 bg-white hover:border-neutral-400"
            }`}
          >
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-neutral-100 text-neutral-700">
              {uploading ? <Loader2 className="h-5 w-5 animate-spin" /> : <Upload className="h-5 w-5" />}
            </div>
            <p className="mt-3 text-sm font-semibold text-neutral-900">
              {cvFilename ? `Uploaded: ${cvFilename}` : "Hey, upload your resume."}
            </p>
            <p className="mt-1 text-xs text-neutral-500">
              Drag and drop PDF, DOCX, or TXT here, or browse from your computer
            </p>
            <label className="mt-4 inline-flex cursor-pointer items-center gap-2 rounded-lg bg-neutral-900 px-4 py-2 text-xs font-medium text-white hover:bg-neutral-800">
              <FileText className="h-3.5 w-3.5" />
              Choose CV File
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

          <div className="space-y-4 rounded-2xl border border-neutral-200 bg-white p-5">
            <h2 className="text-sm font-semibold text-neutral-900">A few quick questions</h2>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-neutral-700">Your full name</label>
                <input
                  value={facts.name}
                  onChange={(e) => setFacts({ ...facts, name: e.target.value })}
                  placeholder="e.g. Aarav Mehta"
                  className="mt-1 w-full rounded-lg border border-neutral-300 px-3 py-1.5 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-700">Your email (for test sends)</label>
                <input
                  value={facts.email}
                  onChange={(e) => setFacts({ ...facts, email: e.target.value })}
                  placeholder="you@example.com"
                  className="mt-1 w-full rounded-lg border border-neutral-300 px-3 py-1.5 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-neutral-700">Current city</label>
                <input
                  value={facts.current_city}
                  onChange={(e) => setFacts({ ...facts, current_city: e.target.value })}
                  placeholder="Bengaluru / Mumbai / Delhi NCR"
                  className="mt-1 w-full rounded-lg border border-neutral-300 px-3 py-1.5 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-700">Hometown</label>
                <input
                  value={facts.hometown}
                  onChange={(e) => setFacts({ ...facts, hometown: e.target.value })}
                  placeholder="e.g. Pune / Jaipur"
                  className="mt-1 w-full rounded-lg border border-neutral-300 px-3 py-1.5 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-700">
                What do you spend real time on outside school or work?
              </label>
              <textarea
                rows={3}
                value={facts.outside_work_story}
                onChange={(e) => setFacts({ ...facts, outside_work_story: e.target.value })}
                placeholder="e.g. Building open-source AI agents, running half-marathons in Cubbon Park, playing blitz chess, mentoring at E-Cell..."
                className="mt-1 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-700">Preferred startup stages</label>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {STAGES.map((st) => {
                  const active = facts.target_stages.includes(st);
                  return (
                    <button
                      key={st}
                      type="button"
                      onClick={() => toggleStage(st)}
                      className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                        active
                          ? "border-indigo-600 bg-indigo-50 text-indigo-700"
                          : "border-neutral-200 bg-white text-neutral-600 hover:border-neutral-300"
                      }`}
                    >
                      {st}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* Right: Mapped-style "What Proffer read" editable fact cards */}
        <div className="space-y-4 lg:col-span-6">
          <div className="rounded-2xl border border-neutral-200 bg-white p-5">
            <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
              <div>
                <h2 className="text-sm font-semibold text-neutral-900">What Proffer read</h2>
                <p className="text-xs text-neutral-500">
                  Facts extracted from your CV and answers. Edit any chip before matching.
                </p>
              </div>
              <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700">
                Grounded Facts
              </span>
            </div>

            <div className="mt-4 space-y-4">
              {chipGroups.map((g) => (
                <div key={g.key} className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wide text-neutral-500">{g.label}</span>
                    <span className="text-[11px] text-neutral-400">{(facts[g.key] || []).length} items</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(facts[g.key] || []).map((item) => {
                      const src = facts.source_map[item] || "From CV";
                      return (
                        <span
                          key={item}
                          title={src}
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium ${
                            src === "From your answers"
                              ? "border-indigo-200 bg-indigo-50 text-indigo-800"
                              : "border-neutral-200 bg-neutral-50 text-neutral-800"
                          }`}
                        >
                          {item}
                          <button
                            type="button"
                            onClick={() => removeChip(g.key, item)}
                            className="ml-0.5 rounded-full text-neutral-400 hover:text-neutral-700"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </span>
                      );
                    })}
                    {(facts[g.key] || []).length === 0 && (
                      <span className="text-xs italic text-neutral-400">None extracted yet — add below or upload CV</span>
                    )}
                  </div>
                  <div className="flex gap-1.5 pt-1">
                    <input
                      value={newChips[g.key] || ""}
                      onChange={(e) => setNewChips({ ...newChips, [g.key]: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          addChip(g.key);
                        }
                      }}
                      placeholder={g.placeholder}
                      className="w-full rounded-lg border border-neutral-200 px-2.5 py-1 text-xs focus:border-indigo-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => addChip(g.key)}
                      className="inline-flex items-center rounded-lg border border-neutral-200 px-2.5 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-50"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}

              {/* Structured Links & Profiles */}
              <div className="space-y-2 border-t border-neutral-100 pt-3">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-neutral-500">
                    <Link2 className="h-3.5 w-3.5 text-indigo-500" />
                    Links & Profiles
                  </span>
                  <span className="text-[11px] text-neutral-400">{(facts.links || []).length} links</span>
                </div>

                {(facts.links || []).length > 0 ? (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {(facts.links || []).map((lnk) => (
                      <div
                        key={lnk.url}
                        className="flex items-center justify-between gap-2 rounded-xl border border-neutral-200 bg-neutral-50/70 px-3 py-2"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${linkBadgeStyle(
                                lnk.category
                              )}`}
                            >
                              {lnk.category === "GitHub" || lnk.category === "Coding & ML" ? (
                                <Code2 className="h-2.5 w-2.5" />
                              ) : (
                                <Globe className="h-2.5 w-2.5" />
                              )}
                              {lnk.category}
                            </span>
                          </div>
                          <a
                            href={lnk.url}
                            target="_blank"
                            rel="noreferrer"
                            title={lnk.url}
                            className="mt-1 flex items-center gap-1 truncate font-mono-code text-[11px] font-medium text-indigo-700 hover:underline"
                          >
                            <span className="truncate">{lnk.label}</span>
                            <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                          </a>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeLink(lnk.url)}
                          className="rounded-md p-1 text-neutral-400 hover:bg-neutral-200/70 hover:text-neutral-700"
                          title="Remove link"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs italic text-neutral-400">
                    No GitHub, LinkedIn, or portfolio links detected yet — add below or upload CV
                  </p>
                )}

                <div className="flex gap-1.5 pt-1">
                  <input
                    value={newLinkUrl}
                    onChange={(e) => setNewLinkUrl(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addLink();
                      }
                    }}
                    placeholder="Add profile or project URL (e.g. https://github.com/username)"
                    className="w-full rounded-lg border border-neutral-200 px-2.5 py-1 text-xs focus:border-indigo-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={addLink}
                    className="inline-flex items-center rounded-lg border border-neutral-200 px-2.5 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>

            <div className="mt-6 flex items-center justify-between border-t border-neutral-100 pt-4">
              <div className="text-xs text-neutral-500">
                Ready to rank <strong className="text-neutral-800">Indian startup founders</strong>
              </div>
              <button
                type="button"
                onClick={handleSaveAndContinue}
                disabled={saving}
                className="inline-flex items-center gap-2 rounded-xl bg-neutral-900 px-5 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-neutral-800 disabled:opacity-50"
              >
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Find Right Founders
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
