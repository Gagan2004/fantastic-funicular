import { useEffect, useMemo, useState } from "react";
import { Check, Cpu, Database, HelpCircle, Loader2, Moon, ShieldCheck, Sun } from "lucide-react";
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
import { ToastProvider, useToast } from "./components/ToastContext";
import { ScreenLoader } from "./components/ScreenLoader";
import { GuidedTour, type TourStop } from "./components/GuidedTour";
import { BackgroundStep } from "./components/BackgroundStep";
import { PeopleStep } from "./components/PeopleStep";
import { FounderProfileDrawer } from "./components/FounderProfileDrawer";
import { ReviewSendStep } from "./components/ReviewSendStep";
import { TrackerStep } from "./components/TrackerStep";
import { AISettingsModal } from "./components/AISettingsModal";
import { StartupDatabaseModal } from "./components/StartupDatabaseModal";

type TabId = "background" | "people" | "review" | "tracker";
type ThemeMode = "dark" | "light";

const AI_PREFS_STORAGE_KEY = "proffer_ai_prefs_v1";
const THEME_STORAGE_KEY = "proffer_theme_v1";
const TOUR_SEEN_KEY = "proffer_tour_seen_v1";

const DEFAULT_AI_CONFIG: AIConfig = {
  provider: "grounded_oss",
  ollama_url: "http://localhost:11434",
  ollama_model: "llama3.2:3b",
  gemini_api_key: "",
  gemini_model: "gemini-2.5-flash",
  hf_model: "Qwen/Qwen2.5-0.5B-Instruct",
  fallback_to_grounded: true,
};

function loadSavedAiPrefs(): AIConfig {
  try {
    const raw = localStorage.getItem(AI_PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_AI_CONFIG;
    const parsed = JSON.parse(raw) as Partial<AIConfig>;
    return {
      ...DEFAULT_AI_CONFIG,
      provider: parsed.provider || DEFAULT_AI_CONFIG.provider,
      ollama_url: parsed.ollama_url || DEFAULT_AI_CONFIG.ollama_url,
      ollama_model: parsed.ollama_model || DEFAULT_AI_CONFIG.ollama_model,
      gemini_model: parsed.gemini_model || DEFAULT_AI_CONFIG.gemini_model,
      hf_model: parsed.hf_model || DEFAULT_AI_CONFIG.hf_model,
      fallback_to_grounded:
        typeof parsed.fallback_to_grounded === "boolean"
          ? parsed.fallback_to_grounded
          : DEFAULT_AI_CONFIG.fallback_to_grounded,
      gemini_api_key: "",
    };
  } catch {
    return DEFAULT_AI_CONFIG;
  }
}

function getInitialTheme(): ThemeMode {
  try {
    return localStorage.getItem(THEME_STORAGE_KEY) === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

function AppWorkspace() {
  const { showToast } = useToast();

  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);
  const [tab, setTab] = useState<TabId>("background");
  const [aiConfig, setAiConfig] = useState<AIConfig>(loadSavedAiPrefs);
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [dbModalOpen, setDbModalOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);

  const [profile, setProfile] = useState<ProfileResponse | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [matches, setMatches] = useState<MatchItem[]>([]);
  const [semanticEngine, setSemanticEngine] = useState("onnx_minilm_l6_v2");
  const [loadingMatches, setLoadingMatches] = useState(false);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [activeProfileMatch, setActiveProfileMatch] = useState<MatchItem | null>(null);

  const [drafts, setDrafts] = useState<EmailDraft[]>([]);
  const [draftNotices, setDraftNotices] = useState<string[]>([]);
  const [generatingDrafts, setGeneratingDrafts] = useState(false);
  const [generatingFounderId, setGeneratingFounderId] = useState<string | null>(null);

  const [outreachItems, setOutreachItems] = useState<OutreachItem[]>([]);
  const [bannerError, setBannerError] = useState<string | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === "dark") {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  function handleAiConfigChange(next: AIConfig) {
    setAiConfig(next);
    try {
      const { gemini_api_key: _omit, ...safePrefs } = next;
      localStorage.setItem(AI_PREFS_STORAGE_KEY, JSON.stringify(safePrefs));
    } catch {
      // ignore storage errors
    }
  }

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
      if (activeProfileMatch) {
        const refreshed = res.matches.find((m) => m.founder.id === activeProfileMatch.founder.id);
        if (refreshed) setActiveProfileMatch(refreshed);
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
      .catch(() => undefined)
      .finally(() => {
        setLoadingProfile(false);
        try {
          if (localStorage.getItem(TOUR_SEEN_KEY) !== "1") {
            setTourOpen(true);
          }
        } catch {
          // ignore storage errors
        }
      });
  }, []);

  function closeTour() {
    setTourOpen(false);
    try {
      localStorage.setItem(TOUR_SEEN_KEY, "1");
    } catch {
      // ignore storage errors
    }
  }

  function handleProfileSaved(saved: ProfileResponse) {
    setProfile(saved);
    void refreshMatches(saved.id);
    void refreshOutreach(saved.id);
  }

  async function handleGenerateDrafts(founderIds: string[]) {
    if (!profile || founderIds.length === 0 || generatingDrafts) return;
    setBannerError(null);
    setGeneratingDrafts(true);
    setGeneratingFounderId(founderIds.length === 1 ? founderIds[0] : null);
    try {
      const res = await generateEmails({
        profile_id: profile.id,
        founder_ids: founderIds,
        tone: "concise_direct",
        ai_config: aiConfig,
      });
      setDrafts(res.drafts);
      setDraftNotices(res.notices);
      setActiveProfileMatch(null);
      setTab("review");
      showToast(
        `Queued ${res.drafts.length} personalized ${res.drafts.length === 1 ? "draft" : "drafts"}`,
        "success"
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to generate email drafts.";
      setBannerError(msg);
      showToast(msg, "error");
    } finally {
      setGeneratingDrafts(false);
      setGeneratingFounderId(null);
    }
  }

  function handleToggleSelect(founderId: string) {
    setSelectedIds((prev) =>
      prev.includes(founderId) ? prev.filter((id) => id !== founderId) : [...prev, founderId]
    );
  }

  function handleSelectTopN(n: number) {
    setSelectedIds(matches.slice(0, n).map((m) => m.founder.id));
    showToast(`Selected top ${Math.min(n, matches.length)} ranked founders`, "info");
  }

  function handleClearSelected() {
    setSelectedIds([]);
  }

  const contactedMap = useMemo(() => {
    const map: Record<string, OutreachItem> = {};
    for (const item of outreachItems) {
      if (!map[item.founder_id]) {
        map[item.founder_id] = item;
      }
    }
    return map;
  }, [outreachItems]);

  const activeDrawerIndex = useMemo(() => {
    if (!activeProfileMatch) return -1;
    return matches.findIndex((m) => m.founder.id === activeProfileMatch.founder.id);
  }, [activeProfileMatch, matches]);

  const providerLabel =
    aiConfig.provider === "grounded_oss"
      ? "Grounded OSS"
      : aiConfig.provider === "ollama"
      ? `Ollama (${aiConfig.ollama_model})`
      : aiConfig.provider === "gemini"
      ? `Gemini (${aiConfig.gemini_model})`
      : "Local HF";

  const steps: {
    id: TabId;
    num: number;
    label: string;
    badge?: string;
    completed: boolean;
    disabled: boolean;
  }[] = [
    {
      id: "background",
      num: 1,
      label: "Background",
      completed: Boolean(profile),
      disabled: false,
    },
    {
      id: "people",
      num: 2,
      label: "People",
      badge: matches.length ? String(matches.length) : undefined,
      completed: matches.length > 0 && drafts.length > 0,
      disabled: !profile,
    },
    {
      id: "review",
      num: 3,
      label: "Review & Send",
      badge: drafts.length ? String(drafts.length) : undefined,
      completed: outreachItems.length > 0,
      disabled: !profile,
    },
    {
      id: "tracker",
      num: 4,
      label: "Tracker",
      badge: outreachItems.length ? String(outreachItems.length) : undefined,
      completed: false,
      disabled: !profile && outreachItems.length === 0,
    },
  ];

  return (
    <div className="flex min-h-screen flex-col bg-zinc-50 text-zinc-950 transition-colors duration-150 dark:bg-[#09090B] dark:text-zinc-100">
      <ScreenLoader />

      {/* Top Navbar */}
      <header className="sticky top-0 z-30 border-b border-zinc-200 bg-white/95 backdrop-blur-sm dark:border-zinc-800 dark:bg-[#09090B]/95">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
          {/* Brand */}
          <button
            type="button"
            onClick={() => setTab("background")}
            className="flex items-center gap-2.5 text-left"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-zinc-900 text-xs font-bold text-white dark:bg-zinc-100 dark:text-zinc-950">
              P
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold tracking-tight text-zinc-950 dark:text-white">
                  Proffer
                </span>
                <span className="rounded border border-zinc-200 bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
                  India Startups
                </span>
              </div>
            </div>
          </button>

          {/* 4-Step Pipeline Stepper */}
          <nav
            data-tour="stepper"
            aria-label="Workflow steps"
            className="order-3 flex w-full items-center gap-1 overflow-x-auto rounded-lg border border-zinc-200 bg-zinc-100/70 p-1 text-xs dark:border-zinc-800 dark:bg-[#111113] lg:order-2 lg:w-auto"
          >
            {steps.map((st) => {
              const active = tab === st.id;
              return (
                <button
                  key={st.id}
                  type="button"
                  disabled={st.disabled}
                  onClick={() => setTab(st.id)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition ${
                    active
                      ? "bg-white text-zinc-950 shadow-xs ring-1 ring-zinc-200 dark:bg-zinc-800 dark:text-white dark:ring-zinc-700"
                      : "text-zinc-600 hover:text-zinc-950 disabled:cursor-not-allowed disabled:opacity-40 dark:text-zinc-400 dark:hover:text-zinc-100"
                  }`}
                >
                  <span
                    className={`flex h-4 w-4 items-center justify-center rounded text-[10px] font-bold ${
                      active
                        ? "bg-emerald-500 text-zinc-950"
                        : st.completed
                        ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                        : "bg-zinc-200 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400"
                    }`}
                  >
                    {st.completed && !active ? <Check className="h-2.5 w-2.5" /> : st.num}
                  </span>
                  <span>{st.label}</span>
                  {st.badge && (
                    <span
                      className={`rounded px-1.5 py-0.2 font-mono-code text-[10px] ${
                        active
                          ? "bg-zinc-100 text-zinc-800 dark:bg-zinc-900 dark:text-emerald-400"
                          : "bg-zinc-200/80 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400"
                      }`}
                    >
                      {st.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Right Controls */}
          <div className="order-2 flex items-center gap-2 lg:order-3">
            <button
              type="button"
              onClick={() => setTourOpen(true)}
              title="Open interactive walkthrough"
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50 dark:border-zinc-800 dark:bg-[#111113] dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <HelpCircle className="h-3.5 w-3.5 text-emerald-500" />
              <span className="hidden sm:inline">Guide</span>
            </button>
            <button
              type="button"
              data-tour="startup-db"
              onClick={() => setDbModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50 dark:border-zinc-800 dark:bg-[#111113] dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <Database className="h-3.5 w-3.5 text-zinc-500 dark:text-zinc-400" />
              <span className="hidden sm:inline">Startup DB</span>
            </button>
            <button
              type="button"
              data-tour="ai-engine"
              onClick={() => setAiModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-800 transition hover:bg-zinc-50 dark:border-zinc-800 dark:bg-[#111113] dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <Cpu className="h-3.5 w-3.5 text-emerald-500" />
              <span>{providerLabel}</span>
            </button>
            <button
              type="button"
              onClick={() => setTheme((prev) => (prev === "dark" ? "light" : "dark"))}
              title={theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode"}
              aria-label={theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode"}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-200 bg-white text-zinc-700 transition hover:bg-zinc-100 dark:border-zinc-800 dark:bg-[#111113] dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 px-4 py-7 sm:px-6">
        {bannerError && (
          <div className="mx-auto mb-5 max-w-6xl rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-200">
            {bannerError}
          </div>
        )}

        {generatingDrafts && (
          <div className="mx-auto mb-5 flex max-w-6xl items-center gap-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs font-medium text-emerald-900 dark:text-emerald-200">
            <Loader2 className="h-4 w-4 animate-spin text-emerald-500" />
            <span>
              Crafting grounded personalized outreach {generatingFounderId ? "draft" : "drafts"} with{" "}
              <strong className="font-semibold">{providerLabel}</strong>...
            </span>
          </div>
        )}

        {tab === "background" && (
          <BackgroundStep
            profile={profile}
            loadingProfile={loadingProfile}
            matchesCount={matches.length}
            loadingMatches={loadingMatches}
            aiConfig={aiConfig}
            onOpenAiSettings={() => setAiModalOpen(true)}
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
            contactedMap={contactedMap}
            generatingDrafts={generatingDrafts}
            generatingFounderId={generatingFounderId}
            onToggleSelect={handleToggleSelect}
            onSelectTopN={handleSelectTopN}
            onClearSelected={handleClearSelected}
            onOpenProfile={(m) => setActiveProfileMatch(m)}
            onGenerateDrafts={(ids) => void handleGenerateDrafts(ids)}
          />
        )}

        {tab === "review" && profile && (
          <ReviewSendStep
            profileId={profile.id}
            candidateEmail={profile.facts.email || profile.email}
            cvFilename={profile.cv_filename}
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
      <footer
        data-tour="safe-mode"
        className="border-t border-zinc-200 bg-white px-6 py-4 text-center text-[11px] text-zinc-500 dark:border-zinc-800 dark:bg-[#09090B] dark:text-zinc-500"
      >
        <span className="inline-flex items-center gap-1.5">
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
          Safe Test Mode active — zero real founders are ever emailed. Zero API keys stored in repository.
        </span>
      </footer>

      {/* Drawers & Modals */}
      <FounderProfileDrawer
        match={activeProfileMatch}
        hasPrev={activeDrawerIndex > 0}
        hasNext={activeDrawerIndex >= 0 && activeDrawerIndex < matches.length - 1}
        onPrev={() => {
          if (activeDrawerIndex > 0) setActiveProfileMatch(matches[activeDrawerIndex - 1]);
        }}
        onNext={() => {
          if (activeDrawerIndex >= 0 && activeDrawerIndex < matches.length - 1) {
            setActiveProfileMatch(matches[activeDrawerIndex + 1]);
          }
        }}
        generating={generatingDrafts}
        onClose={() => setActiveProfileMatch(null)}
        onDraftEmail={(fid) => void handleGenerateDrafts([fid])}
        onFounderUpdated={() => {
          if (profile) void refreshMatches(profile.id);
        }}
      />
      <AISettingsModal
        open={aiModalOpen}
        config={aiConfig}
        onChange={handleAiConfigChange}
        onClose={() => setAiModalOpen(false)}
      />
      <StartupDatabaseModal
        open={dbModalOpen}
        onClose={() => setDbModalOpen(false)}
      />
      <GuidedTour
        open={tourOpen}
        onClose={closeTour}
        stops={
          [
            {
              id: "stepper",
              selector: '[data-tour="stepper"]',
              title: "Your 4-Step Outreach Pipeline",
              description:
                "Move cleanly from extracting your background to ranking matching Indian startup founders, reviewing grounded emails, and tracking follow-ups.",
              howItWorks:
                "Start in Background to parse your CV, inspect ranked founders in People, test-send drafts safely in Review & Send, and log replies in Tracker.",
            },
            {
              id: "ai-engine",
              selector: '[data-tour="ai-engine"]',
              title: "AI Engine & Fallback Settings",
              description:
                "Choose how Proffer extracts CV details and writes emails: zero-key Grounded OSS (default), Gemini API (BYO session key), local Ollama, or HuggingFace CPU.",
              howItWorks:
                "Semantic ranking always runs via quantized ONNX MiniLM embeddings. If Gemini or Ollama hits a timeout, 429 rate limit, or bad JSON, Proffer automatically falls back to Grounded OSS so your workflow never breaks.",
              actionLabel: "Preview AI Settings",
              onAction: () => setAiModalOpen(true),
            },
            {
              id: "startup-db",
              selector: '[data-tour="startup-db"]',
              title: "Startup DB & DNS Verification",
              description:
                "Browse the harvested Indian startup directory (YC India, Peak XV, Blume) along with live MX, SPF, and DMARC deliverability telemetry.",
              howItWorks:
                "Every founder email pattern is scored against live DNS mail records, and cost-per-1,000 enrichment economics are tracked transparently inside this modal.",
              actionLabel: "Open Startup DB",
              onAction: () => setDbModalOpen(true),
            },
            {
              id: "cv-upload",
              selector: '[data-tour="cv-upload"]',
              title: "Upload CV or Try Sample CV",
              description:
                "Drop a PDF, DOCX, or TXT resume—or click Load Sample CV at the top right—to populate verifiable education, employer, skill, and link chips.",
              howItWorks:
                "Every extracted chip tracks its provenance (From CV vs. From your answers). Once parsed, click Find Right Founders to rank matches immediately.",
              ensureVisible: () => setTab("background"),
            },
            {
              id: "safe-mode",
              selector: '[data-tour="safe-mode"]',
              title: "Safe Test Mode Guarantee",
              description:
                "Proffer never emails real startup founders directly. Every test-send routes safely to your Local Outbox (.eml), Ethereal sandbox inbox, or your own email address.",
              howItWorks:
                "You can test end-to-end personalization, attachments, and outreach tracking freely without risking unwanted live outreach.",
            },
          ] as TourStop[]
        }
      />
    </div>
  );
}

export function App() {
  return (
    <ToastProvider>
      <AppWorkspace />
    </ToastProvider>
  );
}

export default App;
