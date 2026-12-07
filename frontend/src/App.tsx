import { useEffect, useState } from "react";
import { Cpu, Database, ShieldCheck } from "lucide-react";
import type {
  AIConfig,
  EmailDraft,
  MatchItem,
  OutreachItem,
  ProfileResponse,
} from "./types";
import {
  generateEmails,
  getLatestProfile,
  getMatches,
  listOutreach,
} from "./api";
import { BackgroundStep } from "./components/BackgroundStep";
import { PeopleStep } from "./components/PeopleStep";
import { FounderProfileDrawer } from "./components/FounderProfileDrawer";
import { ReviewSendStep } from "./components/ReviewSendStep";
import { TrackerStep } from "./components/TrackerStep";
import { AISettingsModal } from "./components/AISettingsModal";
import { StartupDatabaseModal } from "./components/StartupDatabaseModal";

type TabId = "background" | "people" | "review" | "tracker";

const DEFAULT_AI_CONFIG: AIConfig = {
  provider: "grounded_oss",
  ollama_url: "http://localhost:11434",
  ollama_model: "llama3.2:3b",
  gemini_api_key: "",
  gemini_model: "gemini-2.5-flash",
  hf_model: "Qwen/Qwen2.5-0.5B-Instruct",
  fallback_to_grounded: true,
};

export function App() {
  const [tab, setTab] = useState<TabId>("background");
  const [aiConfig, setAiConfig] = useState<AIConfig>(DEFAULT_AI_CONFIG);
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [dbModalOpen, setDbModalOpen] = useState(false);

  const [profile, setProfile] = useState<ProfileResponse | null>(null);
  const [matches, setMatches] = useState<MatchItem[]>([]);
  const [semanticEngine, setSemanticEngine] = useState("onnx_minilm_l6_v2");
  const [loadingMatches, setLoadingMatches] = useState(false);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [activeProfileMatch, setActiveProfileMatch] = useState<MatchItem | null>(null);

  const [drafts, setDrafts] = useState<EmailDraft[]>([]);
  const [draftNotices, setDraftNotices] = useState<string[]>([]);
  const [outreachItems, setOutreachItems] = useState<OutreachItem[]>([]);
  const [bannerError, setBannerError] = useState<string | null>(null);

  async function refreshMatches(profileId: number) {
    setLoadingMatches(true);
    setBannerError(null);
    try {
      const res = await getMatches({ profile_id: profileId });
      setMatches(res.matches);
      setSemanticEngine(res.semantic_engine);
      if (res.matches.length > 0 && selectedIds.length === 0) {
        setSelectedIds(res.matches.slice(0, 3).map((m) => m.founder.id));
      }
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : "Failed to compute matches.");
    } finally {
      setLoadingMatches(false);
    }
  }

  async function refreshOutreach(profileId?: number) {
    try {
      const res = await listOutreach(profileId);
      setOutreachItems(res.items);
    } catch {
      // ignore initial empty load
    }
  }

  useEffect(() => {
    void getLatestProfile()
      .then((p) => {
        if (p) {
          setProfile(p);
          void refreshMatches(p.id);
          void refreshOutreach(p.id);
        }
      })
      .catch(() => undefined);
  }, []);

  function handleProfileSaved(saved: ProfileResponse) {
    setProfile(saved);
    void refreshMatches(saved.id);
    void refreshOutreach(saved.id);
  }

  async function handleGenerateDrafts(founderIds: string[]) {
    if (!profile) return;
    setBannerError(null);
    try {
      const res = await generateEmails({
        profile_id: profile.id,
        founder_ids: founderIds,
        tone: "concise_direct",
        ai_config: aiConfig,
      });
      setDrafts(res.drafts);
      setDraftNotices(res.notices);
      setTab("review");
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : "Failed to generate email drafts.");
    }
  }

  function handleToggleSelect(founderId: string) {
    setSelectedIds((prev) =>
      prev.includes(founderId) ? prev.filter((id) => id !== founderId) : [...prev, founderId]
    );
  }

  function handleSelectTopN(n: number) {
    setSelectedIds(matches.slice(0, n).map((m) => m.founder.id));
  }

  const providerLabel =
    aiConfig.provider === "grounded_oss"
      ? "Grounded OSS"
      : aiConfig.provider === "ollama"
      ? `Ollama (${aiConfig.ollama_model})`
      : aiConfig.provider === "gemini"
      ? `Gemini (${aiConfig.gemini_model})`
      : "Local HF";

  return (
    <div className="min-h-screen bg-[#FAFAFA] text-[#111827]">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 border-b border-neutral-200 bg-white/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-neutral-900 text-xs font-bold text-white">
              P
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold tracking-tight text-neutral-900">Proffer</span>
                <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-[10px] font-medium text-neutral-600">
                  India Startups
                </span>
              </div>
              <p className="hidden text-[11px] text-neutral-500 sm:block">
                Warm founder cold-outreach workflow
              </p>
            </div>
          </div>

          {/* 4-Step Pipeline Nav */}
          <nav className="flex items-center gap-1 rounded-xl border border-neutral-200 bg-neutral-50 p-1 text-xs">
            {(
              [
                ["background", "1. Background"],
                ["people", `2. People${matches.length ? ` (${matches.length})` : ""}`],
                ["review", `3. Review & Send${drafts.length ? ` (${drafts.length})` : ""}`],
                ["tracker", `4. Tracker${outreachItems.length ? ` (${outreachItems.length})` : ""}`],
              ] as [TabId, string][]
            ).map(([id, label]) => {
              const disabled = id !== "background" && !profile;
              const active = tab === id;
              return (
                <button
                  key={id}
                  type="button"
                  disabled={disabled}
                  onClick={() => setTab(id)}
                  className={`rounded-lg px-3 py-1.5 font-medium transition ${
                    active
                      ? "bg-white text-neutral-900 shadow-xs ring-1 ring-neutral-200/80"
                      : "text-neutral-600 hover:text-neutral-900 disabled:opacity-40"
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </nav>

          {/* Right Controls */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setDbModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-200 bg-white px-3 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-50"
            >
              <Database className="h-3.5 w-3.5 text-neutral-500" />
              Startup DB
            </button>
            <button
              type="button"
              onClick={() => setAiModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-medium text-indigo-800 hover:bg-indigo-100"
            >
              <Cpu className="h-3.5 w-3.5" />
              {providerLabel}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="px-4 py-7 sm:px-6">
        {bannerError && (
          <div className="mx-auto mb-5 max-w-6xl rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
            {bannerError}
          </div>
        )}

        {tab === "background" && (
          <BackgroundStep
            profile={profile}
            aiConfig={aiConfig}
            onProfileSaved={handleProfileSaved}
            onProceedToMatches={() => setTab("people")}
          />
        )}

        {tab === "people" && profile && (
          <PeopleStep
            matches={matches}
            semanticEngine={semanticEngine}
            loading={loadingMatches}
            selectedIds={selectedIds}
            onToggleSelect={handleToggleSelect}
            onSelectTopN={handleSelectTopN}
            onOpenProfile={(m) => setActiveProfileMatch(m)}
            onGenerateDrafts={(ids) => void handleGenerateDrafts(ids)}
          />
        )}

        {tab === "review" && profile && (
          <ReviewSendStep
            profileId={profile.id}
            candidateEmail={profile.facts.email || profile.email}
            drafts={drafts}
            aiConfig={aiConfig}
            notices={draftNotices}
            onDraftsChanged={setDrafts}
            onSentSuccess={() => void refreshOutreach(profile.id)}
            onBackToPeople={() => setTab("people")}
            onGoToTracker={() => setTab("tracker")}
          />
        )}

        {tab === "tracker" && (
          <TrackerStep
            items={outreachItems}
            onRefresh={() => void refreshOutreach(profile?.id)}
          />
        )}
      </main>

      {/* Footer Safety Reminder */}
      <footer className="border-t border-neutral-200 bg-white px-6 py-4 text-center text-[11px] text-neutral-500">
        <span className="inline-flex items-center gap-1.5">
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
          Safe Test Mode active — zero real founders are ever emailed. Zero API keys stored in repository.
        </span>
      </footer>

      {/* Drawers & Modals */}
      <FounderProfileDrawer
        match={activeProfileMatch}
        onClose={() => setActiveProfileMatch(null)}
        onDraftEmail={(fid) => void handleGenerateDrafts([fid])}
        onFounderUpdated={() => {
          if (profile) void refreshMatches(profile.id);
        }}
      />
      <AISettingsModal
        open={aiModalOpen}
        config={aiConfig}
        onChange={setAiConfig}
        onClose={() => setAiModalOpen(false)}
      />
      <StartupDatabaseModal
        open={dbModalOpen}
        onClose={() => setDbModalOpen(false)}
      />
    </div>
  );
}

export default App;
