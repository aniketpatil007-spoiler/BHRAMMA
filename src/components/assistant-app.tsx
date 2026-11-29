"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { FormEvent, KeyboardEvent, ReactNode } from "react";
import { createPortal } from "react-dom";
import { downloadTextFile, OCR_LANGUAGES, recognizeText } from "@/lib/ocr";
import { apiFetch, getAuthToken, setAuthToken } from "@/lib/client-api";
import AgentsPanel from "@/components/agents-panel";

type ProviderId = "ollama" | "openrouter" | "openai" | "gemini" | "groq";
type ViewId = "chat" | "search" | "files" | "extract" | "agents" | "memory" | "activity" | "actions" | "settings";
type ToolTraceEntry = { name: string; status: string; risk: string; summary: string };
type PendingApproval = { kind: "screen" | "app"; reason: string; app?: string } | null;
type ExtractSource = "screen" | "image" | "document";
type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt?: string;
  provider?: string;
  model?: string;
  pending?: boolean;
  toolTrace?: ToolTraceEntry[];
};
type ProviderStatus = {
  id: ProviderId;
  label: string;
  configured: boolean;
  status: "running" | "offline" | "configured" | "not_configured";
  defaultModel: string;
};
type AppStatus = {
  providers: ProviderStatus[];
  services: { tavily: boolean; elevenlabs: boolean };
  ollama: { running: boolean; models: string[] };
};
type CredentialStatus = { provider: ProviderId; configured: boolean; masked: string | null; origin: string | null };
type MemoryItem = { id: string; content: string; category: string; source: string; createdAt: string };
type ActivityItem = { id: string; action: string; details: string; status: string; createdAt: string };
type ConversationItem = {
  id: string;
  title: string;
  provider: string;
  model: string;
  updatedAt: string;
  preview: string;
};
type SearchResult = { title: string; url: string; content: string; score: number };
type ExtractionItem = {
  id: string;
  source: string;
  label: string;
  content: string;
  preview: string;
  language: string;
  confidence: string | null;
  characters: string;
  createdAt: string;
};
type AuthUser = { id: string; email: string; name: string };
type SettingsState = { provider: ProviderId; model: string; fallbackEnabled: boolean; voiceEnabled: boolean };
type SpeechResultEvent = Event & { results: ArrayLike<ArrayLike<{ transcript?: string }>> };
type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: SpeechResultEvent) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};
type DocumentPipApi = { requestWindow: (options: { width: number; height: number }) => Promise<Window> };

const PROVIDERS: { id: ProviderId; label: string; short: string }[] = [
  { id: "ollama", label: "Ollama Local", short: "Ollama" },
  { id: "openrouter", label: "OpenRouter", short: "Router" },
  { id: "openai", label: "OpenAI", short: "OpenAI" },
  { id: "gemini", label: "Google Gemini", short: "Gemini" },
  { id: "groq", label: "Groq", short: "Groq" },
];
const MODEL_OPTIONS: Record<ProviderId, string[]> = {
  ollama: ["qwen3:4b", "qwen3:8b", "gemma3"],
  openrouter: ["openai/gpt-4o-mini", "google/gemini-2.5-flash", "meta-llama/llama-3.3-70b-instruct"],
  openai: ["gpt-4o-mini", "gpt-4.1-mini", "gpt-4.1"],
  gemini: ["gemini-3.5-flash-lite", "gemini-3.8-flash", "gemini-2.5-pro"],
  groq: ["openai/gpt-oss-120b", "openai/gpt-oss-20b", "qwen/qwen3.8-27b"],
};
const NAV_ITEMS: { id: ViewId; label: string; icon: string }[] = [
  { id: "chat", label: "Assistant", icon: "spark" },
  { id: "agents", label: "Agents", icon: "agents" },
  { id: "extract", label: "Extract text", icon: "fileSearch" },
  { id: "search", label: "Web search", icon: "globe" },
  { id: "files", label: "File studio", icon: "folder" },
  { id: "memory", label: "Memory", icon: "memory" },
  { id: "activity", label: "Activity", icon: "activity" },
];
const EXTRACT_SOURCES: { id: ExtractSource; label: string; hint: string; icon: string }[] = [
  { id: "screen", label: "Screen", hint: "Capture a window and read its text", icon: "screen" },
  { id: "image", label: "Image", hint: "PNG, JPG or WebP with text in it", icon: "fileSearch" },
  { id: "document", label: "Document", hint: "PDF, code, notes and logs", icon: "file" },
];
const APP_ACTIONS = [
  { id: "chrome", label: "Browser", detail: "Open a web tab", icon: "globe" },
  { id: "vscode", label: "VS Code", detail: "Code workspace", icon: "code" },
  { id: "calculator", label: "Calculator", detail: "Quick calculations", icon: "calculator" },
  { id: "notepad", label: "Notepad", detail: "Quick notes", icon: "file" },
  { id: "explorer", label: "File Explorer", detail: "Browse local files", icon: "folder" },
];

const iconPaths: Record<string, ReactNode> = {
  spark: <><path d="m12 3 1.7 5.3L19 10l-5.3 1.7L12 17l-1.7-5.3L5 10l5.3-1.7L12 3Z"/><path d="m19 14 .9 2.1L22 17l-2.1.9L19 20l-.9-2.1L16 17l2.1-.9L19 14Z"/><path d="m5 15 .7 1.8L7.5 17.5l-1.8.7L5 20l-.7-1.8-1.8-.7 1.8-.7L5 15Z"/></>,
  plus: <><path d="M12 5v14M5 12h14"/></>,
  message: <><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H5l1.7-3.4A7.5 7.5 0 1 1 20 11.5Z"/><path d="M9 11h.01M12 11h.01M15 11h.01"/></>,
  globe: <><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></>,
  folder: <><path d="M3.5 6.5h6l2 2H20a1.5 1.5 0 0 1 1.5 1.5v7.8a1.7 1.7 0 0 1-1.7 1.7H4.2a1.7 1.7 0 0 1-1.7-1.7V8.2a1.7 1.7 0 0 1 1-1.7Z"/><path d="M2.8 10h18.7"/></>,
  memory: <><path d="M7 4.5h10A2.5 2.5 0 0 1 19.5 7v10a2.5 2.5 0 0 1-2.5 2.5H7A2.5 2.5 0 0 1 4.5 17V7A2.5 2.5 0 0 1 7 4.5Z"/><path d="M8 9h8M8 12h8M8 15h4M2 8h2.5M2 12h2.5M2 16h2.5M19.5 8H22M19.5 12H22M19.5 16H22"/></>,
  activity: <><path d="M3 12h4l2.2-6 4.1 12 2.2-6H21"/></>,
  settings: <><circle cx="12" cy="12" r="3"/><path d="m19.4 15 .1.1 1.2 2.1-2.1 2.1-2.2-1.2a7.7 7.7 0 0 1-1.6.7l-.6 2.4h-3l-.6-2.4a7.7 7.7 0 0 1-1.6-.7l-2.2 1.2-2.1-2.1 1.2-2.2a7.7 7.7 0 0 1-.7-1.6L2.8 13v-3l2.4-.6a7.7 7.7 0 0 1 .7-1.6L4.7 5.6l2.1-2.1L9 4.7a7.7 7.7 0 0 1 1.6-.7l.6-2.4h3l.6 2.4a7.7 7.7 0 0 1 1.6.7l2.2-1.2 2.1 2.1-1.2 2.2a7.7 7.7 0 0 1 .7 1.6l2.4.6v3l-2.4.6a7.7 7.7 0 0 1-.8 1.4Z"/></>,
  chevron: <><path d="m9 18 6-6-6-6"/></>,
  down: <><path d="m7 10 5 5 5-5"/></>,
  send: <><path d="m21 3-7.5 18-3.6-7.9L2 9.5 21 3Z"/><path d="M10 13.1 21 3"/></>,
  mic: <><rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3M9 21h6"/></>,
  volume: <><path d="M4 10v4h3l5 4V6l-5 4H4Z"/><path d="M16 9a5 5 0 0 1 0 6M18.5 6.5a8.5 8.5 0 0 1 0 11"/></>,
  stop: <><rect x="6" y="6" width="12" height="12" rx="2"/></>,
  screen: <><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M12 17v4M7 9h10M7 12h5"/></>,
  paperclip: <><path d="m8 12.5 6.5-6.5a3 3 0 0 1 4.2 4.2l-8.5 8.5a5 5 0 0 1-7.1-7.1l8.5-8.5"/></>,
  book: <><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v17H6.5A2.5 2.5 0 0 0 4 22V5.5Z"/><path d="M4 17a2.5 2.5 0 0 1 2.5-2.5H20M8 7h8M8 10h6"/></>,
  clock: <><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></>,
  check: <><path d="m5 12 4 4L19 6"/></>,
  close: <><path d="m18 6-12 12M6 6l12 12"/></>,
  shield: <><path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z"/><path d="m9 12 2 2 4-4"/></>,
  arrow: <><path d="M5 12h14M13 6l6 6-6 6"/></>,
  external: <><path d="M14 4h6v6M20 4l-9 9"/><path d="M18 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5"/></>,
  trash: <><path d="M4 7h16M10 11v6M14 11v6M5.5 7l1 13h11l1-13M9 7V4h6v3"/></>,
  copy: <><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/></>,
  code: <><path d="m8 8-4 4 4 4M16 8l4 4-4 4M14 5l-4 14"/></>,
  calculator: <><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8v3H8zM8 14h2M14 14h2M8 17h2M14 17h2"/></>,
  file: <><path d="M6 3h8l5 5v13H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z"/><path d="M14 3v5h5M8 13h8M8 17h6"/></>,
  search: <><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 4.5 4.5"/></>,
  bolt: <><path d="m13 2-9 12h7l-1 8 10-13h-7l1-7Z"/></>,
  dots: <><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></>,
  sun: <><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></>,
  lock: <><rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3"/></>,
  fileSearch: <><path d="M6 3h8l5 5v5M14 3v5h5M6 3a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h5"/><circle cx="16" cy="17" r="3.5"/><path d="m18.5 19.5 2 2"/></>,
  agents: <><rect x="4" y="7" width="16" height="12" rx="3"/><path d="M12 7V4M8 4h8M9 12v2M15 12v2M9.5 16.5h5"/></>,
  play: <><path d="M7 4.5v15l13-7.5-13-7.5Z"/></>,
};

function Icon({ name, size = 18, className = "" }: { name: string; size?: number; className?: string }) {
  return <svg aria-hidden="true" className={`icon ${className}`} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">{iconPaths[name] ?? iconPaths.spark}</svg>;
}

function MessageText({ content }: { content: string }) {
  const parts = content.split(/(```[\s\S]*?```)/g);
  return (
    <div className="message-rich-text">
      {parts.map((part, index) => {
        if (part.startsWith("```") && part.endsWith("```")) {
          const inner = part.slice(3, -3).replace(/^[a-zA-Z0-9_-]+\n/, "");
          return <pre key={index}><code>{inner.trimEnd()}</code></pre>;
        }
        return part.trim() ? <p key={index}>{part.trim()}</p> : null;
      })}
    </div>
  );
}

function formatTime(value?: string) {
  if (!value) return "Just now";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Just now";
  return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function formatDate(value?: string) {
  if (!value) return "Recently";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Recently";
  return date.toLocaleDateString([], { month: "short", day: "numeric" });
}

function niceCategory(category: string) {
  return category.charAt(0).toUpperCase() + category.slice(1);
}

export default function AssistantApp() {
  const [view, setView] = useState<ViewId>("chat");
  const [provider, setProvider] = useState<ProviderId>("ollama");
  const [model, setModel] = useState("qwen3:4b");
  const [fallbackEnabled, setFallbackEnabled] = useState(true);
  const [voiceEnabled, setVoiceEnabled] = useState(false);
  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState<AppStatus | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [activity, setActivity] = useState<ActivityItem[]>([]);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(false);
  const [webEnabled, setWebEnabled] = useState(false);
  const [webAnswer, setWebAnswer] = useState("");
  const [webResults, setWebResults] = useState<SearchResult[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchBusy, setSearchBusy] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [memoryQuery, setMemoryQuery] = useState("");
  const [memoryDraft, setMemoryDraft] = useState("");
  const [memoryCategory, setMemoryCategory] = useState("note");
  const [fileName, setFileName] = useState("");
  const [fileContent, setFileContent] = useState("");
  const [fileBusy, setFileBusy] = useState(false);
  const [extractSource, setExtractSource] = useState<ExtractSource>("screen");
  const [extractLanguage, setExtractLanguage] = useState("eng");
  const [extractBusy, setExtractBusy] = useState(false);
  const [extractProgress, setExtractProgress] = useState("");
  const [extractText, setExtractText] = useState("");
  const [extractMeta, setExtractMeta] = useState<{ label: string; confidence: number | null; words: number } | null>(null);
  const [extractError, setExtractError] = useState("");
  const [extractConsent, setExtractConsent] = useState(false);
  const [extractionList, setExtractionList] = useState<ExtractionItem[]>([]);
  const [agentMode, setAgentMode] = useState(true);
  const [agentKey, setAgentKey] = useState("auto");
  const [agentRoster, setAgentRoster] = useState<{ key: string; name: string; enabled: boolean; isDefault: boolean }[]>([]);
  const [pendingApproval, setPendingApproval] = useState<PendingApproval>(null);
  const [credentials, setCredentials] = useState<CredentialStatus[]>([]);
  const [keyDrafts, setKeyDrafts] = useState<Record<string, string>>({});
  const [keyBusy, setKeyBusy] = useState<string | null>(null);
  const [revealedHelp, setRevealedHelp] = useState(false);
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authName, setAuthName] = useState("");
  const [authError, setAuthError] = useState("");
  const [toast, setToast] = useState("");
  const [compactMode, setCompactMode] = useState(false);
  const [floatingWindow, setFloatingWindow] = useState<Window | null>(null);
  const [floatingRoot, setFloatingRoot] = useState<HTMLElement | null>(null);
  const [pipScreenConsent, setPipScreenConsent] = useState(false);
  const [pipConsentMode, setPipConsentMode] = useState<"analyze" | "extract">("analyze");
  const [screenConsent, setScreenConsent] = useState(false);
  const [screenBusy, setScreenBusy] = useState(false);
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [now, setNow] = useState<Date | null>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const pipFeedRef = useRef<HTMLDivElement>(null);
  const uploadRef = useRef<HTMLInputElement>(null);
  const extractImageRef = useRef<HTMLInputElement>(null);
  const extractDocRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const providerInfo = useMemo(() => PROVIDERS.find((item) => item.id === provider) ?? PROVIDERS[0], [provider]);
  const currentProviderStatus = status?.providers.find((item) => item.id === provider);
  const modelChoices = useMemo(() => {
    const dynamic = provider === "ollama" ? status?.ollama.models ?? [] : [];
    return Array.from(new Set([...MODEL_OPTIONS[provider], ...dynamic, model]));
  }, [provider, status, model]);
  const localReady = status?.ollama.running ?? false;
  const activeTitle = view === "chat" ? "Assistant" : view === "actions" ? "Computer actions" : view.charAt(0).toUpperCase() + view.slice(1);

  function notify(text: string) {
    setToast(text);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 3600);
  }

  async function openFloatingAssistant() {
    if (floatingWindow) {
      floatingWindow.focus();
      return;
    }
    const pipApi = (window as Window & { documentPictureInPicture?: DocumentPipApi }).documentPictureInPicture;
    if (!pipApi) {
      notify("Always-on-top mode needs a current Chrome or Edge browser. The normal chat still works here.");
      return;
    }
    try {
      const pip = await pipApi.requestWindow({ width: 390, height: 560 });
      pip.document.title = "BHRAMA — floating assistant";
      pip.document.documentElement.lang = "en";
      document.head.querySelectorAll('link[rel="stylesheet"], style').forEach((node) => {
        pip.document.head.appendChild(node.cloneNode(true));
      });
      pip.document.body.className = "pip-document";
      const root = pip.document.createElement("div");
      root.id = "bhrama-floating-root";
      pip.document.body.replaceChildren(root);
      pip.addEventListener("pagehide", () => {
        setFloatingWindow(null);
        setFloatingRoot(null);
        setPipScreenConsent(false);
        setPipConsentMode("analyze");
      }, { once: true });
      setFloatingWindow(pip);
      setFloatingRoot(root);
    } catch {
      notify("BHRAMA could not open the floating window. Try using the latest Chrome or Edge.");
    }
  }

  function closeFloatingAssistant() {
    floatingWindow?.close();
    setFloatingWindow(null);
    setFloatingRoot(null);
    setPipScreenConsent(false);
    setPipConsentMode("analyze");
  }

  async function refreshStatus() {
    try {
      const response = await apiFetch("/api/status", { cache: "no-store" });
      if (response.ok) setStatus((await response.json()) as AppStatus);
    } catch {
      // Keep the last known service status while the network reconnects.
    }
  }

  async function refreshConversations() {
    try {
      const response = await apiFetch("/api/conversations", { cache: "no-store" });
      const data = (await response.json()) as { conversations?: ConversationItem[] };
      if (response.ok) setConversations(data.conversations ?? []);
    } catch {
      // The assistant can still be used when recent-history loading fails.
    }
  }

  async function refreshMemories(query = "") {
    try {
      const response = await apiFetch(`/api/memories${query ? `?q=${encodeURIComponent(query)}` : ""}`, { cache: "no-store" });
      const data = (await response.json()) as { memories?: MemoryItem[] };
      if (response.ok) setMemories(data.memories ?? []);
    } catch {
      setMemories([]);
    }
  }

  async function refreshActivity() {
    try {
      const response = await apiFetch("/api/activity", { cache: "no-store" });
      const data = (await response.json()) as { activity?: ActivityItem[] };
      if (response.ok) setActivity(data.activity ?? []);
    } catch {
      setActivity([]);
    }
  }

  async function refreshCredentials() {
    try {
      const response = await apiFetch("/api/credentials", { cache: "no-store" });
      const data = (await response.json()) as { credentials?: CredentialStatus[] };
      if (response.ok) setCredentials(data.credentials ?? []);
    } catch {
      // Credential status is informational; chat still works if keys come from env.
    }
  }

  async function saveCredentialKey(provider: ProviderId) {
    const key = (keyDrafts[provider] ?? "").trim();
    if (!key) {
      notify("Paste an API key first.");
      return;
    }
    setKeyBusy(provider);
    try {
      const response = await apiFetch("/api/credentials", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider, key }),
      });
      const data = (await response.json()) as { masked?: string; error?: string };
      if (!response.ok) throw new Error(data.error || "That key could not be stored.");
      setKeyDrafts((current) => ({ ...current, [provider]: "" }));
      notify(`Key stored encrypted for ${provider} (${data.masked}).`);
      await Promise.all([refreshCredentials(), refreshStatus()]);
      // The new provider is now usable, so make it active immediately.
      await saveSettings({ provider, model: MODEL_OPTIONS[provider][0] });
    } catch (error) {
      notify(error instanceof Error ? error.message : "That key could not be stored.");
    } finally {
      setKeyBusy(null);
    }
  }

  async function removeCredentialKey(provider: ProviderId) {
    if (!window.confirm(`Remove the stored API key for ${provider}? BHRAMA will stop using it.`)) return;
    setKeyBusy(provider);
    try {
      const response = await apiFetch(`/api/credentials?provider=${encodeURIComponent(provider)}`, { method: "DELETE" });
      if (!response.ok) throw new Error("That key could not be removed.");
      notify(`Key removed for ${provider}.`);
      await Promise.all([refreshCredentials(), refreshStatus()]);
    } catch (error) {
      notify(error instanceof Error ? error.message : "That key could not be removed.");
    } finally {
      setKeyBusy(null);
    }
  }

  async function refreshAgents() {
    try {
      const response = await apiFetch("/api/agents", { cache: "no-store" });
      const data = (await response.json()) as { agents?: Array<{ key: string; name: string; enabled: boolean; isDefault: boolean }> };
      if (!response.ok) return;
      const roster = data.agents ?? [];
      setAgentRoster(roster);
      setAgentKey((current) => {
        if (roster.some((agent) => agent.key === current && agent.enabled)) return current;
        return roster.find((agent) => agent.isDefault && agent.enabled)?.key ?? "auto";
      });
    } catch {
      // The roster is optional; chat still works without it.
    }
  }

  async function refreshExtractions() {
    try {
      const response = await apiFetch("/api/extractions", { cache: "no-store" });
      const data = (await response.json()) as { extractions?: ExtractionItem[] };
      if (response.ok) setExtractionList(data.extractions ?? []);
    } catch {
      setExtractionList([]);
    }
  }

  useEffect(() => {
    setNow(new Date());
    const query = new URLSearchParams(window.location.search);
    const extensionPrompt = query.get("prompt");
    if (extensionPrompt) {
      setDraft(extensionPrompt.slice(0, 10000));
      window.history.replaceState(null, "", window.location.pathname);
      setTimeout(() => textRef.current?.focus(), 150);
      notify("Page context received from the BHRAMA extension. Review it before sending.");
    }

    // Secure login handoff: the extension opens /?bhrama_code=…; the one-time
    // code is exchanged for a session and the URL is cleaned before reload.
    const handoffCode = query.get("bhrama_code");
    if (handoffCode) {
      window.history.replaceState(null, "", window.location.pathname);
      void (async () => {
        try {
          const response = await apiFetch("/api/auth/exchange", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ code: handoffCode }),
          });
          const data = (await response.json()) as { token?: string; user?: AuthUser; error?: string };
          if (response.ok && data.token && data.user) {
            setAuthToken(data.token);
            setAuthUser(data.user);
            notify(`Signed in as ${data.user.name || data.user.email}. Your workspace is now synced.`);
          }
        } catch {
          // Expired or used code; the user can sign in manually.
        }
      })();
    }

    const onUnauthorized = () => {
      setAuthUser(null);
      setAuthToken(null);
      setAuthOpen(true);
    };
    window.addEventListener("bhrama:unauthorized", onUnauthorized);

    let cancelled = false;
    const load = async () => {
      if (getAuthToken()) {
        try {
          const me = await apiFetch("/api/auth/me");
          if (me.ok) {
            const data = (await me.json()) as { user?: AuthUser };
            setAuthUser(data.user ?? null);
          } else {
            setAuthToken(null);
          }
        } catch {
          setAuthToken(null);
        }
      }
      const [settingsResult, statusResult] = await Promise.allSettled([
        apiFetch("/api/settings", { cache: "no-store" }).then((response) => response.json()),
        apiFetch("/api/status", { cache: "no-store" }).then((response) => response.json()),
      ]);
      if (cancelled) return;
      if (settingsResult.status === "fulfilled") {
        const data = settingsResult.value as Partial<SettingsState>;
        if (data.provider && PROVIDERS.some((item) => item.id === data.provider)) setProvider(data.provider);
        if (data.model) setModel(data.model);
        if (typeof data.fallbackEnabled === "boolean") setFallbackEnabled(data.fallbackEnabled);
        if (typeof data.voiceEnabled === "boolean") setVoiceEnabled(data.voiceEnabled);
      }
      if (statusResult.status === "fulfilled") setStatus(statusResult.value as AppStatus);
      setReady(true);
      void refreshConversations();
      void refreshMemories();
      void refreshActivity();
      void refreshExtractions();
      void refreshAgents();
      void refreshCredentials();
    };
    void load();
    const statusInterval = setInterval(() => void refreshStatus(), 30_000);
    return () => {
      cancelled = true;
      window.removeEventListener("bhrama:unauthorized", onUnauthorized);
      clearInterval(statusInterval);
      if (toastTimer.current) clearTimeout(toastTimer.current);
      recognitionRef.current?.stop();
      audioRef.current?.pause();
    };
    // Initial app bootstrap only; refresh helpers read no changing state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (view === "memory") void refreshMemories(memoryQuery);
  }, [memoryQuery, view]);

  useEffect(() => {
    if (view === "extract") void refreshExtractions();
  }, [view]);

  useEffect(() => {
    if (pipFeedRef.current) pipFeedRef.current.scrollTop = pipFeedRef.current.scrollHeight;
  }, [messages, loading, floatingRoot]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent | globalThis.KeyboardEvent) => {
      if (event.ctrlKey && event.altKey && event.key.toLowerCase() === "b") {
        event.preventDefault();
        setView("chat");
        window.setTimeout(() => textRef.current?.focus(), 80);
        notify("BHRAMA is ready — shortcut works while this workspace tab is open.");
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setView("chat");
        setConversationId(null);
        setMessages([]);
        setTimeout(() => textRef.current?.focus(), 80);
      }
      if (event.key === "Escape") {
        setScreenConsent(false);
        setPendingAction(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  async function saveSettings(patch: Partial<SettingsState>) {
    const next: SettingsState = {
      provider,
      model,
      fallbackEnabled,
      voiceEnabled,
      ...patch,
    };
    if (patch.provider && patch.provider !== provider && !patch.model) {
      next.model = MODEL_OPTIONS[patch.provider][0];
    }
    setProvider(next.provider);
    setModel(next.model);
    setFallbackEnabled(next.fallbackEnabled);
    setVoiceEnabled(next.voiceEnabled);
    try {
      const response = await apiFetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(next),
      });
      if (!response.ok) notify("That preference could not be saved to the workspace.");
    } catch {
      notify("That preference could not be saved to the workspace.");
    }
  }

  function startNewChat() {
    if (loading) return;
    setView("chat");
    setConversationId(null);
    setMessages([]);
    setWebAnswer("");
    setWebResults([]);
    setWebEnabled(false);
    setFileName("");
    setFileContent("");
    setPendingApproval(null);
    setTimeout(() => textRef.current?.focus(), 60);
  }

  async function openConversation(id: string) {
    if (loading) return;
    try {
      const response = await apiFetch(`/api/conversations/${id}`, { cache: "no-store" });
      const data = (await response.json()) as { messages?: Array<{ id: string; role: string; content: string; createdAt: string }>; conversation?: ConversationItem; error?: string };
      if (!response.ok) throw new Error(data.error || "Conversation could not be opened.");
      const next = (data.messages ?? []).filter((item): item is { id: string; role: "user" | "assistant"; content: string; createdAt: string } => item.role === "user" || item.role === "assistant");
      setMessages(next);
      setConversationId(id);
      setView("chat");
      setWebEnabled(false);
    } catch (error) {
      notify(error instanceof Error ? error.message : "Conversation could not be opened.");
    }
  }

  async function submitSearch(query: string) {
    const value = query.trim();
    if (!value) {
      notify("Add a search query first.");
      return null;
    }
    setSearchBusy(true);
    setSearchError("");
    try {
      const response = await apiFetch("/api/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: value }),
      });
      const data = (await response.json()) as { answer?: string; results?: SearchResult[]; error?: string };
      if (!response.ok) throw new Error(data.error || "Web search could not be completed.");
      setSearchQuery(value);
      setWebAnswer(data.answer ?? "");
      setWebResults(data.results ?? []);
      void refreshActivity();
      return data;
    } catch (error) {
      const text = error instanceof Error ? error.message : "Web search could not be completed.";
      setSearchError(text);
      return null;
    } finally {
      setSearchBusy(false);
    }
  }

  async function submitAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (authBusy) return;
    setAuthBusy(true);
    setAuthError("");
    try {
      const response = await apiFetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: authMode, email: authEmail, password: authPassword, name: authName }),
      });
      const data = (await response.json()) as { token?: string; user?: AuthUser; error?: string };
      if (!response.ok || !data.token || !data.user) throw new Error(data.error || "That sign-in could not be completed.");
      setAuthToken(data.token);
      setAuthUser(data.user);
      setAuthOpen(false);
      setAuthEmail("");
      setAuthPassword("");
      setAuthName("");
      notify(
        authMode === "register"
          ? `Welcome, ${data.user.name || data.user.email}. Your workspace is now synced to this account.`
          : "Signed in. Conversations, memories, settings and plans now sync to your account.",
      );
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : "That sign-in could not be completed.");
    } finally {
      setAuthBusy(false);
    }
  }

  async function signOut() {
    try {
      await apiFetch("/api/auth", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "logout" }) });
    } catch {
      // The local session is cleared regardless.
    }
    setAuthToken(null);
    setAuthUser(null);
    notify("Signed out. You can still use BHRAMA on this device.");
  }

  async function sendMessage(override?: string, contextOverride?: string, focusAfterSend = true) {
    const content = (override ?? draft).trim();
    if (!content || loading) return;
    const userMessage: ChatMessage = { id: `local-${Date.now()}`, role: "user", content, createdAt: new Date().toISOString() };
    setMessages((current) => [...current, userMessage]);
    if (override === undefined) setDraft("");
    setLoading(true);
    setWebAnswer("");
    setWebResults([]);
    let context = contextOverride || "";
    const attachedDocument = fileName && fileContent ? { documentText: fileContent, documentName: fileName } : undefined;
    // In agent mode the document is exposed through the document_context tool instead
    // of being pasted into the prompt, so the agent only pulls it when relevant.
    if (!context && attachedDocument && !agentMode) context = `User-selected file: ${fileName}\n\n${fileContent}`;

    if (webEnabled && !contextOverride) {
      setToast("Searching the live web first…");
      const searchData = await submitSearch(content);
      if (searchData) {
        context = [
          context,
          searchData.answer ? `Tavily summary: ${searchData.answer}` : "",
          ...(searchData.results ?? []).map((item) => `${item.title}\n${item.url}\n${item.content}`),
        ].filter(Boolean).join("\n\n").slice(0, 12000);
      } else {
        setMessages((current) => current.filter((item) => item.id !== userMessage.id));
        if (override === undefined) setDraft(content);
        setWebEnabled(false);
        setLoading(false);
        notify("Live search was unavailable, so your message was not sent. Check Tavily setup and try again.");
        return;
      }
    }

    try {
      const response = await apiFetch(agentMode ? "/api/agent" : "/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: content,
          conversationId,
          provider,
          model,
          context,
          fallbackEnabled,
          ...(agentMode ? { agentKey, ...attachedDocument } : {}),
        }),
      });
      const data = (await response.json()) as {
        answer?: string; error?: string; conversationId?: string; provider?: string; model?: string;
        fellBack?: boolean; toolTrace?: ToolTraceEntry[]; pendingApproval?: PendingApproval;
      };
      if (!response.ok) {
        if (data.conversationId) setConversationId(data.conversationId);
        setMessages((current) => [...current, {
          id: `error-${Date.now()}`,
          role: "assistant",
          content: data.error || "BHRAMA could not complete that request. Please try again.",
          createdAt: new Date().toISOString(),
        }]);
        void refreshConversations();
        void refreshActivity();
        return;
      }
      setConversationId(data.conversationId ?? null);
      const answer: ChatMessage = {
        id: `reply-${Date.now()}`,
        role: "assistant",
        content: data.answer ?? "",
        createdAt: new Date().toISOString(),
        provider: data.provider,
        model: data.model,
        toolTrace: data.toolTrace ?? [],
      };
      setMessages((current) => [...current, answer]);
      if (data.pendingApproval) {
        setPendingApproval(data.pendingApproval);
        notify("An action is waiting for your approval.");
      }
      void refreshConversations();
      void refreshActivity();
      if (data.fellBack) notify(`Primary provider unavailable — replied with ${data.provider}.`);
      if (voiceEnabled) void speak(answer.content);
    } catch {
      setMessages((current) => [...current, {
        id: `error-${Date.now()}`,
        role: "assistant",
        content: "I couldn’t reach the BHRAMA server. Check your connection and try again.",
        createdAt: new Date().toISOString(),
      }]);
    } finally {
      setLoading(false);
      setWebEnabled(false);
      if (focusAfterSend) setTimeout(() => textRef.current?.focus(), 60);
    }
  }

  function handleComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void sendMessage();
    }
  }

  function startMicrophone() {
    const speechWindow = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechRecognition = speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      notify("Voice input is not supported by this browser. Try a Chromium-based browser.");
      return;
    }
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    try {
      const recognition = new SpeechRecognition();
      recognition.lang = "en-US";
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      recognition.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript?.trim();
        if (transcript) setDraft((current) => `${current}${current ? " " : ""}${transcript}`);
      };
      recognition.onerror = () => notify("Microphone input ended. Check browser permission and try again.");
      recognition.onend = () => setListening(false);
      recognitionRef.current = recognition;
      recognition.start();
      setListening(true);
      notify("Listening once. BHRAMA does not record continuously.");
    } catch {
      setListening(false);
      notify("Microphone permission was not granted.");
    }
  }

  function browserSpeak(text: string) {
    if (!("speechSynthesis" in window)) {
      notify("Browser speech is not available on this device.");
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text.slice(0, 3500));
    utterance.rate = 1;
    window.speechSynthesis.speak(utterance);
  }

  async function speak(text: string) {
    if (!text.trim()) return;
    if (status?.services.elevenlabs) {
      try {
        const response = await apiFetch("/api/voice", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text }),
        });
        if (!response.ok) throw new Error("ElevenLabs unavailable");
        const blob = await response.blob();
        const objectUrl = URL.createObjectURL(blob);
        if (audioRef.current) audioRef.current.pause();
        const audio = new Audio(objectUrl);
        audioRef.current = audio;
        audio.onended = () => URL.revokeObjectURL(objectUrl);
        await audio.play();
        void refreshActivity();
        return;
      } catch {
        notify("ElevenLabs was unavailable; using browser voice instead.");
      }
    }
    browserSpeak(text);
  }

  function stopSpeaking() {
    window.speechSynthesis?.cancel();
    audioRef.current?.pause();
    audioRef.current = null;
  }

  async function captureStillImage(
    sourceWindow: Window,
    options: { maxDimension?: number; format?: "image/jpeg" | "image/png"; quality?: number } = {},
  ) {
    const mediaDevices = sourceWindow.navigator.mediaDevices;
    if (!mediaDevices?.getDisplayMedia) throw new Error("Screen sharing is not supported in this browser.");
    const maxDimension = options.maxDimension ?? 1500;
    const format = options.format ?? "image/jpeg";
    let activeStream: MediaStream | null = null;
    let captureVideo: HTMLVideoElement | null = null;
    try {
      activeStream = await mediaDevices.getDisplayMedia({ video: { frameRate: 1 }, audio: false });
      captureVideo = sourceWindow.document.createElement("video");
      captureVideo.srcObject = activeStream;
      captureVideo.muted = true;
      await captureVideo.play();
      await new Promise<void>((resolve) => {
        if (captureVideo?.videoWidth) resolve();
        else if (captureVideo) captureVideo.onloadedmetadata = () => resolve();
      });
      if (!captureVideo?.videoWidth) throw new Error("Screen capture could not be prepared.");
      const scale = Math.min(1, maxDimension / Math.max(captureVideo.videoWidth, captureVideo.videoHeight));
      const canvas = sourceWindow.document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(captureVideo.videoWidth * scale));
      canvas.height = Math.max(1, Math.round(captureVideo.videoHeight * scale));
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Screen capture could not be prepared.");
      context.drawImage(captureVideo, 0, 0, canvas.width, canvas.height);
      return {
        canvas,
        imageData: canvas.toDataURL(format, options.quality ?? 0.74).split(",")[1],
        mimeType: format,
        width: canvas.width,
        height: canvas.height,
      };
    } finally {
      activeStream?.getTracks().forEach((track) => track.stop());
      if (captureVideo) captureVideo.srcObject = null;
    }
  }

  function describeCaptureError(error: unknown, fallback: string) {
    if (error instanceof Error && error.name === "NotAllowedError") return "Screen capture was cancelled. Nothing was shared.";
    return error instanceof Error ? error.message : fallback;
  }

  async function captureScreen(prompt: string, sourceWindow: Window = window) {
    setScreenConsent(false);
    setPipScreenConsent(false);
    setScreenBusy(true);
    try {
      const still = await captureStillImage(sourceWindow, { maxDimension: 1500, format: "image/jpeg", quality: 0.74 });
      const response = await apiFetch("/api/vision", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image: still.imageData, mimeType: "image/jpeg", prompt, provider, model, fallbackEnabled }),
      });
      const data = (await response.json()) as { answer?: string; error?: string; provider?: string; model?: string };
      if (!response.ok) throw new Error(data.error || "Screen analysis could not be completed.");
      setView("chat");
      setMessages((current) => [...current, {
        id: `screen-${Date.now()}`,
        role: "assistant",
        content: `**Screen analysis · ${data.provider ?? provider}**\n\n${data.answer ?? ""}`,
        createdAt: new Date().toISOString(),
        provider: data.provider,
        model: data.model,
      }]);
      notify("Screen analyzed. The image was not stored by BHRAMA.");
      void refreshActivity();
    } catch (error) {
      notify(describeCaptureError(error, "Screen analysis could not be completed."));
    } finally {
      setScreenBusy(false);
    }
  }

  function applyExtraction(result: { text: string; confidence: number | null; words: number }, label: string, source: ExtractSource) {
    setExtractText(result.text);
    setExtractMeta({ label: label.slice(0, 180), confidence: result.confidence, words: result.words });
    setExtractSource(source);
    setExtractError("");
  }

  function trackOcrProgress(stage: string, ratio: number) {
    setExtractProgress(`${stage} · ${Math.round(Math.min(1, Math.max(0, ratio)) * 100)}%`);
  }

  async function extractScreenText(sourceWindow: Window = window) {
    setExtractConsent(false);
    setPipScreenConsent(false);
    setExtractError("");
    setExtractBusy(true);
    setView("extract");
    setExtractProgress("Choose the screen or window to read…");
    try {
      const still = await captureStillImage(sourceWindow, { maxDimension: 2600, format: "image/png" });
      setExtractProgress("Reading text on your device…");
      const result = await recognizeText(still.canvas, extractLanguage, trackOcrProgress);
      applyExtraction(result, `Screen capture · ${still.width}×${still.height}`, "screen");
      notify(`Extracted ${result.words} words. The image stayed on your device.`);
    } catch (error) {
      const message = describeCaptureError(error, "Text extraction failed. Please try again.");
      setExtractError(message);
      notify(message);
    } finally {
      setExtractBusy(false);
      setExtractProgress("");
    }
  }

  async function extractImageFile(file?: File) {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setExtractError("Choose a PNG, JPG or WebP image that contains text.");
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      setExtractError("Images must be smaller than 15 MB.");
      return;
    }
    setExtractError("");
    setExtractBusy(true);
    setExtractProgress("Reading text on your device…");
    try {
      const result = await recognizeText(file, extractLanguage, trackOcrProgress);
      applyExtraction(result, file.name, "image");
      notify(`Extracted ${result.words} words from ${file.name}.`);
    } catch (error) {
      const message = describeCaptureError(error, "Text extraction failed. Please try again.");
      setExtractError(message);
      notify(message);
    } finally {
      setExtractBusy(false);
      setExtractProgress("");
      if (extractImageRef.current) extractImageRef.current.value = "";
    }
  }

  async function extractDocumentFile(file?: File) {
    if (!file) return;
    setExtractError("");
    setExtractBusy(true);
    setExtractProgress("Extracting document text…");
    try {
      const form = new FormData();
      form.append("file", file);
      const response = await apiFetch("/api/files", { method: "POST", body: form });
      const data = (await response.json()) as { content?: string; name?: string; error?: string; truncated?: boolean };
      if (!response.ok) throw new Error(data.error || "This document could not be read.");
      const text = (data.content ?? "").trim();
      if (!text) throw new Error("No readable text was found in this document.");
      setExtractText(text);
      setExtractMeta({
        label: (data.name ?? file.name).slice(0, 180),
        confidence: null,
        words: text.split(/\s+/).filter(Boolean).length,
      });
      setExtractSource("document");
      if (data.truncated) notify("Document text was shortened to the first 32,000 characters.");
      else notify(`Extracted text from ${data.name ?? file.name}.`);
      void refreshActivity();
    } catch (error) {
      const message = describeCaptureError(error, "This document could not be read.");
      setExtractError(message);
      notify(message);
    } finally {
      setExtractBusy(false);
      setExtractProgress("");
      if (extractDocRef.current) extractDocRef.current.value = "";
    }
  }

  async function saveExtraction() {
    const content = extractText.trim();
    if (!content) {
      notify("There is no extracted text to save yet.");
      return;
    }
    try {
      const response = await apiFetch("/api/extractions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          content,
          source: extractSource,
          label: extractMeta?.label,
          language: extractLanguage,
          confidence: extractMeta?.confidence ?? undefined,
        }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(data.error || "The extraction could not be saved.");
      notify("Extraction saved to your workspace.");
      void refreshExtractions();
      void refreshActivity();
    } catch (error) {
      notify(error instanceof Error ? error.message : "The extraction could not be saved.");
    }
  }

  async function deleteExtraction(id: string) {
    try {
      const response = await apiFetch(`/api/extractions?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      if (!response.ok) throw new Error("The extraction could not be deleted.");
      void refreshExtractions();
      notify("Extraction deleted.");
    } catch (error) {
      notify(error instanceof Error ? error.message : "The extraction could not be deleted.");
    }
  }

  async function clearExtractions() {
    if (!window.confirm("Delete every saved extraction? This cannot be undone.")) return;
    try {
      const response = await apiFetch("/api/extractions?all=true", { method: "DELETE" });
      if (!response.ok) throw new Error("Extractions could not be cleared.");
      void refreshExtractions();
      notify("Saved extractions cleared.");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Extractions could not be cleared.");
    }
  }

  async function copyExtracted() {
    if (!extractText.trim()) return;
    try {
      await navigator.clipboard.writeText(extractText);
      notify("Extracted text copied.");
    } catch {
      notify("Your browser blocked clipboard access. Select the text and copy manually.");
    }
  }

  function downloadExtracted() {
    if (!extractText.trim()) return;
    downloadTextFile(extractText, `bhrama-${extractSource}-${Date.now()}.txt`);
    notify("Download started.");
  }

  async function sendExtractedToChat() {
    const text = extractText.trim();
    if (!text) return;
    setView("chat");
    await sendMessage(
      `This is text I extracted from ${extractSource === "screen" ? "my screen" : extractSource === "image" ? "an image" : "a document"}. Clean up obvious OCR mistakes, tell me what matters, and suggest the next step.`,
      `Extracted text (${extractSource}${extractMeta?.label ? `, ${extractMeta.label}` : ""}):\n\n${text.slice(0, 12000)}`,
    );
  }

  async function saveExtractedToMemory() {
    const text = extractText.trim();
    if (!text) return;
    try {
      const response = await apiFetch("/api/memories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: text.slice(0, 5000), category: "note" }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(data.error || "Memory could not be saved.");
      notify("Extracted text saved to memory.");
      void refreshMemories(memoryQuery);
      void refreshActivity();
    } catch (error) {
      notify(error instanceof Error ? error.message : "Memory could not be saved.");
    }
  }

  function loadExtraction(item: ExtractionItem) {
    setExtractText(item.content);
    setExtractMeta({
      label: item.label,
      confidence: item.confidence ? Number.parseInt(item.confidence, 10) : null,
      words: item.content.split(/\s+/).filter(Boolean).length,
    });
    setExtractSource(item.source === "image" || item.source === "document" ? item.source : "screen");
    setExtractError("");
    notify("Saved extraction opened.");
  }

  async function readSelectedFile(file?: File) {
    if (!file) return;
    setFileBusy(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const response = await apiFetch("/api/files", { method: "POST", body: form });
      const data = (await response.json()) as { name?: string; content?: string; error?: string; truncated?: boolean };
      if (!response.ok) throw new Error(data.error || "This file could not be read.");
      setFileName(data.name ?? file.name);
      setFileContent(data.content ?? "");
      if (data.truncated) notify("File text was shortened to keep the request manageable.");
      else notify(`${file.name} is ready to review.`);
      void refreshActivity();
    } catch (error) {
      notify(error instanceof Error ? error.message : "This file could not be read.");
    } finally {
      setFileBusy(false);
      if (uploadRef.current) uploadRef.current.value = "";
    }
  }

  async function saveMemory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!memoryDraft.trim()) return;
    try {
      const response = await apiFetch("/api/memories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: memoryDraft, category: memoryCategory }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(data.error || "Memory could not be saved.");
      setMemoryDraft("");
      notify("Saved to BHRAMA memory.");
      void refreshMemories(memoryQuery);
      void refreshActivity();
    } catch (error) {
      notify(error instanceof Error ? error.message : "Memory could not be saved.");
    }
  }

  async function deleteMemory(id: string) {
    try {
      const response = await apiFetch(`/api/memories?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      if (!response.ok) throw new Error("Memory could not be deleted.");
      void refreshMemories(memoryQuery);
      void refreshActivity();
      notify("Memory deleted.");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Memory could not be deleted.");
    }
  }

  async function clearHistory() {
    if (!window.confirm("Clear every saved conversation? This cannot be undone.")) return;
    try {
      const response = await apiFetch("/api/conversations", { method: "DELETE" });
      if (!response.ok) throw new Error("History could not be cleared.");
      setMessages([]);
      setConversationId(null);
      setConversations([]);
      void refreshActivity();
      notify("Conversation history cleared.");
    } catch (error) {
      notify(error instanceof Error ? error.message : "History could not be cleared.");
    }
  }

  async function approvePendingAction() {
    if (!pendingApproval) return;
    const request = pendingApproval;
    setPendingApproval(null);

    if (request.kind === "screen") {
      await captureScreen(
        request.reason || "Explain what is visible on my screen and guide me through the next step.",
        window,
      );
      return;
    }

    const app = request.app ?? "chrome";
    try {
      const response = await apiFetch("/api/actions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: app, confirmed: true }),
      });
      const data = (await response.json()) as { label?: string; target?: string; note?: string; error?: string };
      if (!response.ok || !data.target) throw new Error(data.error || "That handoff could not be completed.");
      window.open(data.target, "_blank", "noopener,noreferrer");
      notify(`${data.label} handoff requested. ${data.note ?? "The operating system may decline it."}`);
      void refreshActivity();
    } catch (error) {
      notify(error instanceof Error ? error.message : "That handoff could not be completed.");
    }
  }

  async function confirmAction() {
    if (!pendingAction) return;
    try {
      const response = await apiFetch("/api/actions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: pendingAction, confirmed: true }),
      });
      const data = (await response.json()) as { label?: string; target?: string; note?: string; error?: string };
      if (!response.ok || !data.target) throw new Error(data.error || "Action could not be handed off.");
      const target = data.target;
      setPendingAction(null);
      window.open(target, "_blank", "noopener,noreferrer");
      notify(`${data.label} handoff requested. ${data.note ?? "The operating system may decline it."}`);
      void refreshActivity();
    } catch (error) {
      notify(error instanceof Error ? error.message : "Action could not be handed off.");
    }
  }

  const credentialForProvider = credentials.find((item) => item.provider === provider);
  const providerMissingKey = provider !== "ollama" && !currentProviderStatus?.configured;
  const statusText = !currentProviderStatus
    ? "Checking providers"
    : provider === "ollama"
      ? localReady ? "Local model online" : "Ollama offline"
      : currentProviderStatus.configured
        ? `${providerInfo.short} ready`
        : `${providerInfo.short} needs an API key`;
  const statusTone = provider === "ollama" ? localReady ? "good" : "warn" : currentProviderStatus?.configured ? "good" : "warn";
  const dateLabel = now ? now.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" }).toUpperCase() : "YOUR AI WORKSPACE";
  const activeConversation = conversations.find((item) => item.id === conversationId);

  return (
    <div className={`app-shell ${compactMode ? "compact-mode" : ""}`}>
      <aside className="sidebar">
        <div className="brand-lockup">
          <div className="brand-mark"><span></span><i></i></div>
          <div><div className="brand-name">BHRAMA</div><div className="brand-caption">PERSONAL AI</div></div>
          <div className={`brand-presence ${localReady ? "is-up" : ""}`} title={localReady ? "Ollama online" : "Ollama offline"}></div>
        </div>
        <button className="new-chat-button" onClick={startNewChat} disabled={loading}>
          <Icon name="plus" size={17}/><span>New conversation</span><span className="shortcut-mini">⌘ K</span>
        </button>
        <div className="side-section-label">WORKSPACE</div>
        <nav className="side-nav" aria-label="Workspace navigation">
          {NAV_ITEMS.map((item) => (
            <button key={item.id} className={`nav-item ${view === item.id ? "active" : ""}`} onClick={() => setView(item.id)}>
              <Icon name={item.icon} size={17}/><span>{item.label}</span>
              {item.id === "memory" && memories.length > 0 && <span className="nav-count">{memories.length}</span>}
            </button>
          ))}
          <button className={`nav-item ${view === "actions" ? "active" : ""}`} onClick={() => setView("actions")}>
            <Icon name="bolt" size={17}/><span>Computer actions</span><span className="nav-new">SAFE</span>
          </button>
        </nav>
        <div className="side-section-row"><div className="side-section-label">RECENT CHATS</div><button className="tiny-icon-button" aria-label="Start a new chat" onClick={startNewChat}><Icon name="plus" size={14}/></button></div>
        <div className="recent-list">
          {conversations.length ? conversations.slice(0, 5).map((item) => (
            <button className={`recent-item ${item.id === conversationId ? "selected" : ""}`} key={item.id} onClick={() => void openConversation(item.id)}>
              <Icon name="message" size={15}/><span>{item.title || "New conversation"}</span>
            </button>
          )) : <div className="recent-empty">Your conversations will appear here.</div>}
        </div>
        <div className="sidebar-bottom">
          <button className="nav-item" onClick={() => setView("settings")}><Icon name="settings" size={17}/><span>Settings</span><Icon name="chevron" size={14} className="nav-trailing"/></button>
          <div className="sidebar-user">
            <div className="user-avatar">B</div>
            <div className="user-copy"><strong>Private workspace</strong><span>PostgreSQL memory</span></div>
            <span className="online-dot"></span>
          </div>
        </div>
      </aside>

      <main className="main-shell">
        <header className="topbar">
          <div className="topbar-left">
            <div className="breadcrumb"><span>Workspace</span><Icon name="chevron" size={13}/><strong>{activeConversation?.title ?? activeTitle}</strong></div>
          </div>
          <div className="topbar-actions">
            <button
              className={`connection-pill ${statusTone} ${providerMissingKey ? "is-actionable" : ""}`}
              onClick={() => setView("settings")}
              title={providerMissingKey ? "Open settings to add an API key" : "Provider status"}
            >
              <span className="pulse-dot"></span><span>{statusText}</span>
              {providerMissingKey && <span className="pill-fix">Fix</span>}
            </button>
            <div className="topbar-divider"></div>
            <label className="provider-quick-select" aria-label="AI provider">
              <span className="provider-mini-icon"><Icon name={provider === "ollama" ? "memory" : "spark"} size={14}/></span>
              <select value={provider} onChange={(event) => void saveSettings({ provider: event.target.value as ProviderId })}>
                {PROVIDERS.map((item) => <option value={item.id} key={item.id}>{item.short}</option>)}
              </select>
              <Icon name="down" size={13}/>
            </label>
            <label className="model-quick-select" aria-label="AI model">
              <select value={model} onChange={(event) => void saveSettings({ model: event.target.value })}>
                {modelChoices.map((value) => <option value={value} key={value}>{value}</option>)}
              </select><Icon name="down" size={13}/>
            </label>
            <button className={`float-launch-button ${floatingWindow ? "is-active" : ""}`} aria-label="Open always-on-top BHRAMA assistant" title="Keep BHRAMA above your other windows" onClick={() => void openFloatingAssistant()}><Icon name="screen" size={14}/><span>{floatingWindow ? "On screen" : "Float"}</span></button>
            <a href="/api/download-extension" download="BHRAMA_Chrome_Extension.zip" className="extension-download-button" title="Download compiled Chrome Extension (Manifest V3)"><Icon name="down" size={13}/><span>Extension</span></a>
            <button className={`icon-button compact-toggle ${compactMode ? "is-active" : ""}`} aria-label="Toggle compact assistant mode" title="Compact mode" onClick={() => setCompactMode((value) => !value)}><Icon name="screen" size={17}/></button>
            {authUser ? (
              <button className="account-chip" title={`Signed in as ${authUser.name || authUser.email} · open settings`} onClick={() => setView("settings")}>
                <span className="account-avatar">{(authUser.name || authUser.email).charAt(0).toUpperCase()}</span>
                <span className="account-copy"><strong>{(authUser.name || authUser.email).split(/[\s@.]/)[0]}</strong><span>Synced account</span></span>
              </button>
            ) : (
              <button className="sign-in-button" onClick={() => setAuthOpen(true)}><Icon name="spark" size={13}/> Sign in</button>
            )}
          </div>
        </header>

        <div className="workspace-grid">
          <section className="workspace-main" aria-label={`${activeTitle} workspace`}>
            {view === "chat" && (
              <div className={`chat-view ${messages.length ? "has-messages" : ""}`}>
                {messages.length === 0 ? (
                  <div className="welcome-panel">
                    <div className="welcome-date"><span className="date-line"></span>{dateLabel}<span className="date-line"></span></div>
                    <div className="welcome-mark"><span></span><i></i><b></b></div>
                    <div className="welcome-eyebrow"><Icon name="spark" size={14}/> YOUR PERSONAL AI, IN SYNC</div>
                    <h1>A little more clarity.<br/><em>A lot more possibility.</em></h1>
                    <p className="welcome-copy">Think through the tricky bits, find the signal in the noise, and keep your ideas moving.</p>
                    <div className="suggestion-grid">
                      {[
                        { icon: "code", eyebrow: "BUILD SOMETHING", title: "Help me debug a piece of code", prompt: "Help me debug this code. Ask me for the language, the expected behavior, and the error if I haven’t included them yet." },
                        { icon: "book", eyebrow: "LEARN DEEPLY", title: "Explain a VLSI concept simply", prompt: "Explain a VLSI concept clearly, starting with an intuition and then a practical example. Ask me which concept if I haven’t named one." },
                        { icon: "bolt", eyebrow: "MAKE A PLAN", title: "Create a focused GATE study plan", prompt: "Help me make a realistic GATE study plan. Ask about my target exam date, subjects, and available hours before you schedule it." },
                        { icon: "globe", eyebrow: "EXPLORE AN IDEA", title: "Research a new technology", prompt: "Help me research a new technology. Tell me what is established versus uncertain, and suggest useful sources." },
                      ].map((card) => (
                        <button className="suggestion-card" key={card.title} onClick={() => void sendMessage(card.prompt)}>
                          <span className="suggestion-icon"><Icon name={card.icon} size={17}/></span>
                          <span className="suggestion-copy"><span>{card.eyebrow}</span><strong>{card.title}</strong></span>
                          <Icon name="arrow" size={16} className="suggestion-arrow"/>
                        </button>
                      ))}
                    </div>
                    <div className="welcome-footnote"><Icon name="shield" size={14}/> Your prompts stay in your workspace. You choose which provider receives them.</div>
                  </div>
                ) : (
                  <div className="conversation-feed" role="log" aria-live="polite">
                    <div className="conversation-meta"><span>{activeConversation?.title ?? "New conversation"}</span><span className="feed-separator"></span><span>{messages.length} messages</span><button onClick={startNewChat}><Icon name="plus" size={14}/> New chat</button></div>
                    {messages.map((message) => (
                      <article className={`message-row ${message.role}`} key={message.id}>
                        <div className={`message-avatar ${message.role === "assistant" ? "assistant-avatar" : "user-message-avatar"}`}>
                          {message.role === "assistant" ? <span className="mini-orb"></span> : "Y"}
                        </div>
                        <div className="message-body-wrap">
                          <div className="message-heading"><strong>{message.role === "assistant" ? "BHRAMA" : "You"}</strong><span>{formatTime(message.createdAt)}</span>{message.provider && <span className="message-provider">{message.provider} · {message.model}</span>}</div>
                          <div className={`message-bubble ${message.role === "assistant" ? "assistant-bubble" : "user-bubble"}`}>
                            {message.pending ? <div className="thinking-dots"><i></i><i></i><i></i><span>BHRAMA is thinking</span></div> : <MessageText content={message.content}/>}
                          </div>
                          {message.role === "assistant" && message.toolTrace && message.toolTrace.length > 0 && (
                            <div className="tool-trace">
                              <span className="tool-trace-label"><Icon name="agents" size={11}/> TOOL TRACE</span>
                              {message.toolTrace.map((entry, index) => (
                                <span className={`tool-trace-chip trace-${entry.status}`} key={`${entry.name}-${index}`} title={entry.summary}>
                                  <Icon name={entry.status === "completed" ? "check" : entry.status === "blocked" ? "shield" : entry.status === "awaiting_approval" ? "lock" : "close"} size={11}/>
                                  {entry.name}<em>{entry.status.replace(/_/g, " ")}</em>
                                </span>
                              ))}
                            </div>
                          )}
                          {message.role === "assistant" && !message.pending && (
                            <div className="message-tools">
                              <button title="Read response aloud" onClick={() => void speak(message.content)}><Icon name="volume" size={14}/> Listen</button>
                              <button title="Copy response" onClick={() => { void navigator.clipboard?.writeText(message.content); notify("Response copied."); }}><Icon name="copy" size={13}/> Copy</button>
                            </div>
                          )}
                        </div>
                      </article>
                    ))}
                    {loading && <article className="message-row assistant"><div className="message-avatar assistant-avatar"><span className="mini-orb"></span></div><div className="message-body-wrap"><div className="message-heading"><strong>BHRAMA</strong><span>working on it</span></div><div className="message-bubble assistant-bubble"><div className="thinking-dots"><i></i><i></i><i></i><span>{webEnabled ? "Searching and thinking" : "Thinking through this"}</span></div></div></div></article>}
                    <div className="conversation-endnote"><span className="mini-orb"></span> BHRAMA can make mistakes. Check important details.</div>
                  </div>
                )}

                <div className="composer-area">
                  {pendingApproval && <div className="approval-card">
                    <span className="approval-icon"><Icon name={pendingApproval.kind === "screen" ? "screen" : "external"} size={17}/></span>
                    <div className="approval-copy">
                      <strong>{pendingApproval.kind === "screen" ? "BHRAMA wants to analyze your screen" : `BHRAMA wants to open ${pendingApproval.app ?? "an app"}`}</strong>
                      <span>{pendingApproval.reason}</span>
                      <em>{pendingApproval.kind === "screen" ? "You still choose which screen to share, and the image is not stored." : "This is an allowlisted browser handoff. Your operating system may decline it."}</em>
                    </div>
                    <div className="approval-actions">
                      <button className="outline-button" onClick={() => { setPendingApproval(null); notify("Approval dismissed. Nothing was run."); }}>Dismiss</button>
                      <button className="primary-button" disabled={screenBusy} onClick={() => void approvePendingAction()}><Icon name="check" size={14}/> Approve</button>
                    </div>
                  </div>}
                  {(webEnabled || (fileName && fileContent)) && <div className="composer-context-row">
                    {webEnabled && <span className="context-chip web-chip"><Icon name="globe" size={13}/> Live web search on <button onClick={() => setWebEnabled(false)} aria-label="Turn off web search"><Icon name="close" size={12}/></button></span>}
                    {fileName && fileContent && <span className="context-chip file-chip"><Icon name="file" size={13}/>{fileName}<button onClick={() => { setFileName(""); setFileContent(""); }} aria-label="Remove attached file"><Icon name="close" size={12}/></button></span>}
                  </div>}
                  <div className="composer-box">
                    <textarea
                      ref={textRef}
                      value={draft}
                      onChange={(event) => setDraft(event.target.value)}
                      onKeyDown={handleComposerKeyDown}
                      placeholder="Ask BHRAMA anything…"
                      rows={2}
                      aria-label="Message BHRAMA"
                      disabled={loading}
                    />
                    <div className="composer-toolbar">
                      <div className="composer-left-tools">
                        <input ref={uploadRef} className="visually-hidden" type="file" accept=".pdf,.txt,.md,.csv,.py,.js,.jsx,.ts,.tsx,.json,.yaml,.yml,.html,.css,.c,.h,.cpp,.v,.sv,.sql,.log" onChange={(event) => void readSelectedFile(event.target.files?.[0])}/>
                        <button className="composer-tool" title="Attach a text or PDF file" onClick={() => uploadRef.current?.click()}><Icon name="paperclip" size={16}/><span>Attach</span></button>
                        <button className={`composer-tool ${webEnabled ? "selected" : ""}`} title="Include a Tavily web search" onClick={() => setWebEnabled((value) => !value)}><Icon name="globe" size={16}/><span>Web</span><span className={`tool-dot ${status?.services.tavily ? "ready" : ""}`}></span></button>
                        <button className={`composer-tool ${listening ? "recording" : ""}`} title="Use voice input once" onClick={startMicrophone}><Icon name={listening ? "stop" : "mic"} size={16}/><span>{listening ? "Stop" : "Voice"}</span></button>
                        <button className="composer-tool screen-tool" title="Request screen analysis" onClick={() => setScreenConsent(true)} disabled={screenBusy}><Icon name="screen" size={16}/><span>{screenBusy ? "Analyzing" : "Screen"}</span></button>
                        <span className="composer-divider"></span>
                        <button className={`composer-tool agent-tool ${agentMode ? "selected" : ""}`} title="Agent mode lets BHRAMA choose and call its own tools" onClick={() => setAgentMode((value) => !value)}><Icon name="agents" size={16}/><span>Agent</span><span className={`tool-dot ${agentMode ? "ready" : ""}`}></span></button>
                        {agentMode && <select className="agent-quick-select" value={agentKey} onChange={(event) => setAgentKey(event.target.value)} aria-label="Active agent">{agentRoster.filter((agent) => agent.enabled).map((agent) => <option key={agent.key} value={agent.key}>{agent.name}</option>)}</select>}
                      </div>
                      <div className="composer-send-group"><span className="enter-hint">↵ to send</span><button className="send-button" onClick={() => void sendMessage()} disabled={!draft.trim() || loading} aria-label="Send message"><Icon name="send" size={17}/></button></div>
                    </div>
                  </div>
                  <div className="composer-foot"><span><Icon name="lock" size={12}/> {agentMode ? `Agent: ${agentRoster.find((agent) => agent.key === agentKey)?.name ?? "BHRAMA"} chooses its own tools` : `Provider: ${providerInfo.label} · tools are manual`}</span><span>Shift + Enter for a new line</span></div>
                </div>
              </div>
            )}

            {view === "search" && (
              <div className="page-content search-page">
                <div className="page-kicker"><Icon name="globe" size={14}/> LIVE RESEARCH</div>
                <h1 className="page-title">Find the signal.</h1>
                <p className="page-subtitle">Search current sources with Tavily, then bring the results back into your conversation.</p>
                <form className="search-form" onSubmit={(event) => { event.preventDefault(); void submitSearch(searchQuery); }}>
                  <Icon name="search" size={19}/><input value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} placeholder="Try “latest FPGA internships in India”…" aria-label="Search the web"/><button disabled={searchBusy || !searchQuery.trim()}>{searchBusy ? <span className="mini-loader"></span> : <><span>Search web</span><Icon name="arrow" size={15}/></>}</button>
                </form>
                {!status?.services.tavily && <div className="inline-notice"><Icon name="shield" size={16}/><span>Tavily is not configured. Add <code>TAVILY_API_KEY</code> on the server to enable live search.</span><button onClick={() => setView("settings")}>Settings</button></div>}
                {searchError && <div className="error-banner"><Icon name="close" size={15}/>{searchError}</div>}
                {webAnswer && <div className="search-answer-card"><div className="answer-label"><span className="answer-spark"><Icon name="spark" size={14}/></span> QUICK ANSWER <span className="powered-label">TAVILY</span></div><p>{webAnswer}</p></div>}
                {webResults.length > 0 ? <div className="search-results"><div className="section-heading-row"><h2>Sources</h2><span>{webResults.length} results</span></div>{webResults.map((result, index) => <a className="search-result-card" href={result.url} target="_blank" rel="noreferrer" key={`${result.url}-${index}`}><div className="result-meta"><span className="result-number">0{index + 1}</span><span>{new URL(result.url).hostname}</span><Icon name="external" size={13}/></div><h3>{result.title}</h3><p>{result.content}</p><span className="result-link">Open source <Icon name="arrow" size={13}/></span></a>)}</div> : !searchBusy && !searchError && <div className="search-empty"><div className="empty-orbit"><Icon name="globe" size={23}/></div><strong>Curiosity, meet current sources.</strong><span>Your search results will appear here, with links you can verify.</span></div>}
                {searchResultsFooter(webResults.length > 0, () => { const context = [webAnswer ? `Tavily summary: ${webAnswer}` : "", ...webResults.map((item) => `${item.title}\n${item.url}\n${item.content}`)].filter(Boolean).join("\n\n"); setView("chat"); void sendMessage(searchQuery ? `Summarize these current web results about “${searchQuery}”. Cite the source URLs and note any uncertainty.` : "Summarize these current web search results and cite their sources.", context); })}
              </div>
            )}

            {view === "files" && (
              <div className="page-content files-page">
                <div className="page-kicker"><Icon name="folder" size={14}/> FILE STUDIO</div>
                <h1 className="page-title">Bring your work into focus.</h1>
                <p className="page-subtitle">Choose a text, code, or PDF file. BHRAMA extracts it here; nothing is analyzed until you ask.</p>
                <div className="file-drop-card">
                  <div className="file-drop-art"><div className="file-sheet"><span></span><span></span><span></span><b><Icon name="spark" size={16}/></b></div><div className="file-orbit one"></div><div className="file-orbit two"></div></div>
                  <h2>{fileName || "Start with a file"}</h2>
                  <p>{fileName ? "Your selected document is ready for a closer look." : "Code, notes, PDFs, and project docs — all in one calm place."}</p>
                  <input className="visually-hidden" id="studio-file-input" type="file" accept=".pdf,.txt,.md,.csv,.py,.js,.jsx,.ts,.tsx,.json,.yaml,.yml,.html,.css,.c,.h,.cpp,.v,.sv,.sql,.log" onChange={(event) => void readSelectedFile(event.target.files?.[0])}/>
                  <label className="primary-button file-pick-button" htmlFor="studio-file-input">{fileBusy ? <><span className="mini-loader"></span> Reading file…</> : <><Icon name="paperclip" size={16}/>{fileName ? "Choose another file" : "Choose a file"}</>}</label>
                  <span className="file-supported">PDF · TXT · MD · CSV · PY · TS · SV · and more <span>·</span> up to 10 MB</span>
                </div>
                {fileContent && <div className="file-preview-card"><div className="file-preview-head"><div><span className="file-type-badge">{fileName.split(".").pop()?.toUpperCase() || "FILE"}</span><strong>{fileName}</strong><span>{fileContent.length.toLocaleString()} characters</span></div><button className="icon-button" onClick={() => { setFileName(""); setFileContent(""); }} title="Remove document"><Icon name="trash" size={15}/></button></div><pre className="file-preview-text">{fileContent.slice(0, 8000)}{fileContent.length > 8000 ? "\n\n…preview shortened" : ""}</pre><div className="file-preview-footer"><span><Icon name="shield" size={14}/> Selected-file text is not sent to an AI until you ask.</span><button className="primary-button" onClick={() => { setView("chat"); void sendMessage(`Please summarize and explain the selected file “${fileName}”. Call out key ideas, assumptions, and questions I should ask.`, `Selected file: ${fileName}\n\n${fileContent}`); }}>Ask BHRAMA <Icon name="arrow" size={15}/></button></div></div>}
                <div className="privacy-note"><Icon name="lock" size={15}/><span>Files are processed by this app server. If you send file text to a cloud provider, that provider will receive the text you selected.</span></div>
              </div>
            )}

            {view === "extract" && (
              <div className="page-content extract-page">
                <div className="page-kicker"><Icon name="fileSearch" size={14}/> LOCAL TEXT EXTRACTION</div>
                <h1 className="page-title">Pull the words out.</h1>
                <p className="page-subtitle">Read text from your screen, an image, or a document. Screen and image OCR runs inside your browser — the picture never leaves your device.</p>

                <div className="extract-source-grid" role="group" aria-label="Extraction source">
                  {EXTRACT_SOURCES.map((source) => (
                    <button className={`extract-source-card ${extractSource === source.id ? "selected" : ""}`} key={source.id} onClick={() => setExtractSource(source.id)} aria-pressed={extractSource === source.id}>
                      <span className="extract-source-icon"><Icon name={source.icon} size={18}/></span>
                      <span className="extract-source-copy"><strong>{source.label}</strong><span>{source.hint}</span></span>
                      {extractSource === source.id && <span className="extract-source-check"><Icon name="check" size={12}/></span>}
                    </button>
                  ))}
                </div>

                <div className="extract-control-card">
                  <div className="extract-control-row">
                    <div className="extract-control-copy">
                      <strong>{extractSource === "screen" ? "Extract text from your screen" : extractSource === "image" ? "Extract text from an image" : "Extract text from a document"}</strong>
                      <span>{extractSource === "screen" ? "Pick a window or screen; BHRAMA reads it once, locally." : extractSource === "image" ? "Screenshots, photos of notes, circuit labels or error dialogs." : "PDF, code, Markdown, notes and logs — text is read on the server."}</span>
                    </div>
                    <label className="extract-language" aria-label="OCR language">
                      <span>LANGUAGE</span>
                      <select value={extractLanguage} onChange={(event) => setExtractLanguage(event.target.value)} disabled={extractSource === "document"}>
                        {OCR_LANGUAGES.map((language) => <option key={language.value} value={language.value}>{language.label}</option>)}
                      </select>
                    </label>
                  </div>

                  <div className="extract-action-row">
                    {extractSource === "screen" && <button className="primary-button extract-primary" disabled={extractBusy} onClick={() => setExtractConsent(true)}><Icon name="screen" size={15}/>{extractBusy ? "Working…" : "Choose screen & extract"}</button>}
                    {extractSource === "image" && <>
                      <input className="visually-hidden" id="extract-image-input" ref={extractImageRef} type="file" accept="image/png,image/jpeg,image/webp,image/bmp" onChange={(event) => void extractImageFile(event.target.files?.[0])}/>
                      <label className="primary-button extract-primary" htmlFor="extract-image-input"><Icon name="paperclip" size={15}/>{extractBusy ? "Working…" : "Choose an image"}</label>
                    </>}
                    {extractSource === "document" && <>
                      <input className="visually-hidden" id="extract-doc-input" ref={extractDocRef} type="file" accept=".pdf,.txt,.md,.csv,.py,.js,.jsx,.ts,.tsx,.json,.yaml,.yml,.html,.css,.c,.h,.cpp,.v,.sv,.sql,.log" onChange={(event) => void extractDocumentFile(event.target.files?.[0])}/>
                      <label className="primary-button extract-primary" htmlFor="extract-doc-input"><Icon name="folder" size={15}/>{extractBusy ? "Working…" : "Choose a document"}</label>
                    </>}
                    <button className="outline-button" disabled={!extractText.trim() || extractBusy} onClick={() => { setExtractText(""); setExtractMeta(null); setExtractError(""); }}><Icon name="close" size={14}/> Clear result</button>
                  </div>

                  {(extractBusy || extractProgress) && <div className="extract-progress"><span className="extract-progress-track"><span className="extract-progress-fill" style={{ width: `${Math.max(6, Number(extractProgress.match(/(\d+)%/)?.[1] ?? 12))}%` }}></span></span><span className="extract-progress-text">{extractProgress || "Working…"}</span></div>}
                  {extractError && <div className="error-banner extract-error"><Icon name="close" size={15}/>{extractError}</div>}
                  {extractSource === "document" && <div className="extract-hint"><Icon name="info" size={14}/><span>Scanned or image-only PDFs have no text layer. Open the PDF, then use <strong>Screen</strong> extraction to read it with OCR.</span></div>}
                </div>

                {extractText.trim() ? (
                  <div className="extract-result-card">
                    <div className="extract-result-head">
                      <div className="extract-result-title">
                        <span className="extract-result-badge">{extractSource.toUpperCase()}</span>
                        <strong>{extractMeta?.label || "Extracted text"}</strong>
                      </div>
                      <div className="extract-result-stats">
                        <span>{extractMeta?.words ?? extractText.split(/\s+/).filter(Boolean).length} words</span>
                        <span>{extractText.length.toLocaleString()} characters</span>
                        {extractMeta?.confidence != null && Number.isFinite(extractMeta.confidence) && <span>{Math.round(extractMeta.confidence)}% confidence</span>}
                        <span>{extractLanguage.toUpperCase()}</span>
                      </div>
                    </div>
                    <textarea className="extract-result-text" value={extractText} onChange={(event) => setExtractText(event.target.value)} rows={12} aria-label="Extracted text — edit before sending"/>
                    <div className="extract-result-actions">
                      <button className="outline-button" onClick={() => void copyExtracted()}><Icon name="copy" size={14}/> Copy</button>
                      <button className="outline-button" onClick={downloadExtracted}><Icon name="down" size={14}/> Download .txt</button>
                      <button className="outline-button" onClick={() => void saveExtraction()}><Icon name="memory" size={14}/> Save extraction</button>
                      <button className="outline-button" onClick={() => void saveExtractedToMemory()}><Icon name="plus" size={14}/> To memory</button>
                      <button className="primary-button extract-send" onClick={() => void sendExtractedToChat()}><Icon name="send" size={14}/> Ask BHRAMA about it</button>
                    </div>
                    <div className="extract-result-note"><Icon name="shield" size={13}/><span>You can edit the text before sending. Nothing reaches an AI provider until you press <strong>Ask BHRAMA about it</strong>.</span></div>
                  </div>
                ) : !extractBusy && (
                  <div className="search-empty extract-empty">
                    <div className="empty-orbit"><Icon name="fileSearch" size={23}/></div>
                    <strong>Nothing extracted yet</strong>
                    <span>Choose a source above. Larger, sharper text gives the best OCR results — zoom in before capturing a screen.</span>
                  </div>
                )}

                <div className="extract-tips">
                  <div className="extract-tips-heading"><Icon name="bolt" size={14}/> GET CLEANER RESULTS</div>
                  <div className="extract-tips-grid">
                    <div><strong>Bigger text wins</strong><span>Zoom the page or IDE before capturing. Small anti-aliased text is the usual cause of OCR errors.</span></div>
                    <div><strong>Capture one region</strong><span>Share a single window rather than the whole desktop to keep the text large and readable.</span></div>
                    <div><strong>Pick the right language</strong><span>Hindi or mixed English + Hindi improves Devanagari recognition for notes and slides.</span></div>
                    <div><strong>Review before sending</strong><span>Fix obvious character mistakes in the editable result, then send it to BHRAMA.</span></div>
                  </div>
                </div>

                <div className="extract-history">
                  <div className="extract-history-head">
                    <div><h2>Saved extractions</h2><span>{extractionList.length} saved {extractionList.length === 1 ? "item" : "items"}</span></div>
                    {extractionList.length > 0 && <button className="danger-outline-button" onClick={() => void clearExtractions()}><Icon name="trash" size={13}/> Clear all</button>}
                  </div>
                  {extractionList.length ? <div className="extract-history-list">{extractionList.map((item) => (
                    <article className="extract-history-card" key={item.id}>
                      <div className="extract-history-top">
                        <span className={`extract-history-badge badge-${item.source}`}>{item.source.toUpperCase()}</span>
                        <strong>{item.label}</strong>
                        <span className="extract-history-meta">{Number(item.characters || 0).toLocaleString()} chars{item.confidence ? ` · ${item.confidence}` : ""} · {item.language.toUpperCase()}</span>
                      </div>
                      <p>{item.preview}{item.content.length > item.preview.length ? "…" : ""}</p>
                      <div className="extract-history-actions">
                        <span><Icon name="clock" size={12}/>{formatDate(item.createdAt)} · {formatTime(item.createdAt)}</span>
                        <div><button className="outline-button" onClick={() => loadExtraction(item)}>Open <Icon name="arrow" size={13}/></button><button className="icon-button subtle" title="Delete extraction" onClick={() => void deleteExtraction(item.id)}><Icon name="trash" size={14}/></button></div>
                      </div>
                    </article>
                  ))}</div> : <div className="empty-state-card"><div className="empty-orbit"><Icon name="memory" size={22}/></div><strong>No saved extractions</strong><span>Extract some text, then press <strong>Save extraction</strong> to keep it here.</span></div>}
                </div>

                <div className="privacy-note"><Icon name="lock" size={15}/><span>Screen and image OCR runs locally in your browser. Only extracted text you choose to send leaves your device, and only saved extractions are stored in PostgreSQL.</span></div>
              </div>
            )}

            {view === "agents" && (
              <AgentsPanel
                provider={provider}
                model={model}
                documentText={fileContent || undefined}
                documentName={fileName || undefined}
                activeAgentKey={agentKey}
                notify={notify}
                onUseAgent={(key) => {
                  setAgentKey(key);
                  setAgentMode(true);
                  setView("chat");
                  setTimeout(() => textRef.current?.focus(), 60);
                  notify(`Now chatting with the ${agentRoster.find((agent) => agent.key === key)?.name ?? key} agent.`);
                }}
              />
            )}

            {view === "memory" && (
              <div className="page-content memory-page">
                <div className="page-kicker"><Icon name="memory" size={14}/> YOUR SECOND BRAIN</div>
                <h1 className="page-title">Good things, remembered.</h1>
                <p className="page-subtitle">Save project context and preferences so they’re easy to find later. You’re in control of every note.</p>
                <form className="memory-create-card" onSubmit={(event) => void saveMemory(event)}><div className="memory-create-icon"><Icon name="plus" size={19}/></div><div className="memory-create-fields"><label htmlFor="memory-content">Add a memory</label><textarea id="memory-content" value={memoryDraft} onChange={(event) => setMemoryDraft(event.target.value)} placeholder="e.g. My current project uses a Basys 3 board and Verilog…" rows={2}/><div className="memory-create-bottom"><select value={memoryCategory} onChange={(event) => setMemoryCategory(event.target.value)} aria-label="Memory category"><option value="note">Note</option><option value="project">Project</option><option value="preference">Preference</option><option value="study">Study</option><option value="idea">Idea</option></select><button className="primary-button" disabled={!memoryDraft.trim()}>Save memory <Icon name="arrow" size={14}/></button></div></div></form>
                <div className="memory-list-head"><div><h2>Saved memories</h2><span>{memories.length} {memories.length === 1 ? "item" : "items"}</span></div><label className="memory-search"><Icon name="search" size={15}/><input value={memoryQuery} onChange={(event) => setMemoryQuery(event.target.value)} placeholder="Search memory…" aria-label="Search saved memories"/>{memoryQuery && <button onClick={() => setMemoryQuery("")} type="button" aria-label="Clear memory search"><Icon name="close" size={13}/></button>}</label></div>
                <div className="memory-grid">{memories.length ? memories.map((item) => <article className="memory-card" key={item.id}><div className="memory-card-top"><span className={`category-tag tag-${item.category}`}>{niceCategory(item.category)}</span><button className="icon-button subtle" title="Delete memory" onClick={() => void deleteMemory(item.id)}><Icon name="trash" size={14}/></button></div><p>{item.content}</p><div className="memory-card-footer"><span><Icon name="clock" size={12}/>{formatDate(item.createdAt)}</span><span>Saved by you</span></div></article>) : <div className="empty-state-card"><div className="empty-orbit"><Icon name="memory" size={22}/></div><strong>{memoryQuery ? "No matching memories" : "Nothing saved just yet"}</strong><span>{memoryQuery ? "Try a different search term." : "Add a project detail or preference above to get started."}</span></div>}</div>
                <div className="memory-private-note"><Icon name="shield" size={15}/> Memories are stored in your PostgreSQL workspace and can be deleted at any time.</div>
              </div>
            )}

            {view === "activity" && (
              <div className="page-content activity-page">
                <div className="page-kicker"><Icon name="activity" size={14}/> TRANSPARENCY, BUILT IN</div>
                <h1 className="page-title">A clear trail.</h1>
                <p className="page-subtitle">See what BHRAMA did, what you approved, and when. Computer handoffs are always logged.</p>
                <div className="activity-summary-row"><div className="activity-summary-card"><span>RECENT EVENTS</span><strong>{activity.length.toString().padStart(2, "0")}</strong><small>latest in this workspace</small></div><div className="activity-summary-card"><span>APPROVAL REQUIRED</span><strong>Always</strong><small>before an OS handoff</small></div><div className="activity-summary-card"><span>DESTRUCTIVE ACTIONS</span><strong>Blocked</strong><small>never run by this app</small></div></div>
                <div className="timeline-card"><div className="timeline-heading"><div><h2>Recent activity</h2><span>Newest first · up to 80 events</span></div><button className="icon-button" title="Refresh activity" onClick={() => void refreshActivity()}><Icon name="activity" size={15}/></button></div>{activity.length ? <div className="timeline-list">{activity.map((item, index) => <div className="timeline-item" key={item.id}><div className={`timeline-marker ${item.status === "blocked" ? "blocked" : item.status === "pending" ? "pending" : ""}`}><Icon name={item.status === "blocked" ? "shield" : activityIcon(item.action)} size={14}/></div><div className="timeline-content"><div className="timeline-title-row"><strong>{item.action}</strong><span className={`activity-status status-${item.status}`}>{item.status}</span></div><p>{item.details}</p><span>{formatDate(item.createdAt)} · {formatTime(item.createdAt)}</span></div>{index < activity.length - 1 && <div className="timeline-stem"/>}</div>)}</div> : <div className="empty-state-card activity-empty"><div className="empty-orbit"><Icon name="activity" size={22}/></div><strong>No events yet</strong><span>Assistant turns, searches, memory changes, and approved handoffs will show here.</span></div>}</div>
                <div className="activity-privacy"><Icon name="lock" size={14}/> API keys and message contents are not written to the activity log.</div>
              </div>
            )}

            {view === "actions" && (
              <div className="page-content actions-page">
                <div className="page-kicker"><Icon name="bolt" size={14}/> APPROVAL-FIRST AUTOMATION</div>
                <h1 className="page-title">Your hands on the wheel.</h1>
                <p className="page-subtitle">Request a safe handoff to an installed Windows app. BHRAMA never runs shell commands or changes files on your behalf.</p>
                <div className="action-safety-banner"><div className="safety-emblem"><Icon name="shield" size={19}/></div><div><strong>Nothing happens without your say-so.</strong><span>Every handoff asks for your approval first. The browser or Windows may still decline the request.</span></div><span className="safety-live"><i></i> APPROVAL REQUIRED</span></div>
                <h2 className="action-section-title">Safe app handoffs</h2>
                <div className="app-action-grid">{APP_ACTIONS.map((action) => <article className="app-action-card" key={action.id}><div className={`app-action-icon app-${action.id}`}><Icon name={action.icon} size={19}/></div><div className="app-action-copy"><strong>{action.label}</strong><span>{action.detail}</span></div><button className="small-outline-button" onClick={() => setPendingAction(action.id)}>Open <Icon name="external" size={13}/></button></article>)}</div>
                <div className="blocked-action-card"><div className="blocked-lock"><Icon name="lock" size={17}/></div><div><strong>Always blocked by BHRAMA</strong><p>File deletion · disk formatting · passwords · payments · account changes · administrative commands · security settings</p></div><span>NO SHELL</span></div>
                <div className="action-footnote"><Icon name="info" size={15}/> This browser workspace cannot reliably control the Windows system tray, global shortcuts, or application processes. Opened links are OS handoff requests, not proof that an app launched.</div>
              </div>
            )}

            {view === "settings" && (
              <div className="page-content settings-page">
                <div className="page-kicker"><Icon name="settings" size={14}/> YOUR WORKSPACE, YOUR RULES</div>
                <h1 className="page-title">Make it yours.</h1>
                <p className="page-subtitle">Choose where BHRAMA thinks, how it speaks, and what stays private.</p>
                <div className="settings-section"><div className="settings-section-heading"><div><h2>AI provider</h2><p>Credentials stay on the server. They are never sent to the browser.</p></div><span className="settings-section-icon"><Icon name="spark" size={18}/></span></div><div className="provider-settings-grid">{PROVIDERS.map((item) => { const info = status?.providers.find((entry) => entry.id === item.id); const selected = provider === item.id; return <button className={`provider-card ${selected ? "selected" : ""}`} key={item.id} onClick={() => void saveSettings({ provider: item.id })}><div className={`provider-logo logo-${item.id}`}><Icon name={item.id === "ollama" ? "memory" : "spark"} size={18}/></div><div className="provider-card-copy"><strong>{item.label}</strong><span>{item.id === "ollama" ? info?.status === "running" ? "Local model online" : "Not running" : info?.configured ? "Key configured" : "Not configured"}</span></div><span className={`provider-status-dot ${info?.configured && (item.id !== "ollama" || localReady) ? "ready" : ""}`}></span>{selected && <span className="provider-selected-check"><Icon name="check" size={13}/></span>}</button>; })}</div><div className="setting-model-row"><div><strong>Model</strong><span>Use a listed model or enter another supported model ID.</span></div><div className="model-input-wrap"><input list="bhrama-model-options" value={model} onChange={(event) => setModel(event.target.value)} onBlur={() => void saveSettings({ model })} onKeyDown={(event) => { if (event.key === "Enter") void saveSettings({ model }); }} aria-label="Model ID"/><datalist id="bhrama-model-options">{modelChoices.map((item) => <option key={item} value={item}/>)}</datalist><Icon name="down" size={14}/></div></div><div className="setting-toggle-row"><div className="toggle-copy"><strong>Try configured fallback providers</strong><span>If the selected provider is unavailable, try the next configured provider in a safe order.</span></div><button className={`toggle-switch ${fallbackEnabled ? "on" : ""}`} role="switch" aria-checked={fallbackEnabled} aria-label="Enable provider fallback" onClick={() => void saveSettings({ fallbackEnabled: !fallbackEnabled })}><i></i></button></div></div>

                <div className="settings-section credential-section">
                  <div className="settings-section-heading">
                    <div><h2>AI credentials</h2><p>“Provider not configured” means this server has no usable API key for that provider. Paste a key here and it is encrypted, stored in PostgreSQL, and used immediately.</p></div>
                    <button className="text-button" onClick={() => setRevealedHelp((value) => !value)}><Icon name="info" size={14}/> {revealedHelp ? "Hide help" : "How this works"}</button>
                  </div>
                  {revealedHelp && <div className="credential-help">
                    <div><strong>What “not configured” means</strong><span>BHRAMA calls AI providers from this server. A provider only works if the server holds an API key for it. If a key is missing, that provider cannot send a request — so BHRAMA reports it rather than failing silently.</span></div>
                    <div><strong>Where keys live</strong><span>Environment variables are used first. Keys pasted below are encrypted with AES-256-GCM and saved in this workspace's PostgreSQL database, so they survive restarts and rebuilds. Plaintext is never sent back to the browser, never logged, and only shown masked.</span></div>
                    <div><strong>Where to get a key</strong><span>OpenRouter: openrouter.ai/settings/keys (one key reaches many models). Groq: console.groq.com. Gemini: aistudio.google.com. OpenAI: platform.openai.com. Tavily for web search: tavily.com. ElevenLabs for voice: elevenlabs.io.</span></div>
                  </div>}
                  <div className="credential-list">
                    {credentials.map((credential) => (
                      <div className="credential-row" key={credential.provider}>
                        <div className="credential-head">
                          <span className={`provider-logo logo-${credential.provider}`}><Icon name={credential.provider === "ollama" ? "memory" : "spark"} size={15}/></span>
                          <div className="credential-copy"><strong>{PROVIDERS.find((item) => item.id === credential.provider)?.label ?? credential.provider}</strong>
                            <span className={credential.configured ? "text-good" : "text-muted"}>
                              {credential.configured ? `Configured · ${credential.masked} · ${credential.origin === "vault" ? "stored here" : "from environment"}` : "Not configured — paste a key below"}
                            </span>
                          </div>
                          {credential.configured && credential.origin === "vault" && (
                            <button className="danger-outline-button" disabled={keyBusy === credential.provider} onClick={() => void removeCredentialKey(credential.provider)}><Icon name="trash" size={13}/> Remove</button>
                          )}
                        </div>
                        <div className="credential-input-row">
                          <input
                            type="password"
                            value={keyDrafts[credential.provider] ?? ""}
                            onChange={(event) => setKeyDrafts((current) => ({ ...current, [credential.provider]: event.target.value }))}
                            onKeyDown={(event) => { if (event.key === "Enter") void saveCredentialKey(credential.provider); }}
                            placeholder={credential.configured ? "Replace with a new key (optional)" : "Paste API key (sk-or-v1-… , gsk_… , AIza…)"}
                            autoComplete="off"
                            aria-label={`${credential.provider} API key`}
                          />
                          <button className="primary-button" disabled={keyBusy === credential.provider || !(keyDrafts[credential.provider] ?? "").trim()} onClick={() => void saveCredentialKey(credential.provider)}>
                            {keyBusy === credential.provider ? <><span className="mini-loader"></span> Saving…</> : <><Icon name="check" size={14}/> Save key</>}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="permission-footnote"><Icon name="lock" size={14}/><span>Keys are write-only from the browser's point of view: you paste one, BHRAMA stores it encrypted and shows only a masked form such as <code>sk-o****16fc</code>. Use a restricted key and rotate it if it was ever shared in a chat.</span></div>
                </div>

                <div className="settings-section"><div className="settings-section-heading"><div><h2>Service status</h2><p>Readiness only. Full API keys are never displayed.</p></div><button className="text-button" onClick={() => void refreshStatus()}><Icon name="activity" size={14}/> Refresh</button></div><div className="service-status-grid">{[...(status?.providers ?? []).map((item) => ({ name: item.label, ready: item.id === "ollama" ? localReady : item.configured, value: item.id === "ollama" ? localReady ? "Running" : "Offline" : item.configured ? "Configured" : "Not configured" })), { name: "Tavily Search", ready: status?.services.tavily ?? false, value: status?.services.tavily ? "Configured" : "Not configured" }, { name: "ElevenLabs Voice", ready: status?.services.elevenlabs ?? false, value: status?.services.elevenlabs ? "Configured" : "Not configured" }].map((item) => <div className="service-status-item" key={item.name}><span className={`service-state-icon ${item.ready ? "ready" : ""}`}><Icon name={item.ready ? "check" : "close"} size={13}/></span><span>{item.name}</span><strong className={item.ready ? "text-good" : "text-muted"}>{item.value}</strong></div>)}</div><div className="status-help"><Icon name="info" size={14}/><span>Set secrets in the server environment (see <code>.env.example</code>), then restart the app. For local chat, start Ollama and pull a compatible model.</span></div></div>

                <div className="settings-section voice-settings"><div className="settings-section-heading"><div><h2>Voice</h2><p>Speak only when you choose, or enable speech for new replies.</p></div><span className="settings-section-icon"><Icon name="volume" size={18}/></span></div><div className="setting-toggle-row"><div className="toggle-copy"><strong>Speak new responses</strong><span>{status?.services.elevenlabs ? "ElevenLabs is configured; browser speech is the fallback." : "Uses built-in browser text-to-speech when available."}</span></div><button className={`toggle-switch ${voiceEnabled ? "on" : ""}`} role="switch" aria-checked={voiceEnabled} aria-label="Enable voice output" onClick={() => void saveSettings({ voiceEnabled: !voiceEnabled })}><i></i></button></div><div className="voice-tools-row"><button className="outline-button" onClick={() => browserSpeak("Hello, I am BHRAMA. Your voice controls are ready.")}><Icon name="volume" size={15}/> Test browser voice</button><button className="outline-button" onClick={stopSpeaking}><Icon name="stop" size={15}/> Stop speaking</button><span className="voice-privacy"><Icon name="mic" size={13}/> Voice input starts only after you tap the microphone.</span></div></div>

                <div className="settings-section data-settings"><div className="settings-section-heading"><div><h2>Data & privacy</h2><p>Manage your saved conversations and understand where data goes.</p></div><span className="settings-section-icon"><Icon name="shield" size={18}/></span></div><div className="data-control-row"><div><strong>Account</strong><span>{authUser ? `Signed in as ${authUser.email} · conversations, memories, settings and plans sync to this account` : "Not signed in · data is stored for this device only. Sign in to sync it to your account and the Chrome extension."}</span></div>{authUser ? <button className="danger-outline-button" onClick={() => void signOut()}><Icon name="close" size={14}/> Sign out</button> : <button className="primary-button" onClick={() => setAuthOpen(true)}>Sign in</button>}</div><div className="data-control-row"><div><strong>Conversation history</strong><span>{conversations.length} saved {conversations.length === 1 ? "conversation" : "conversations"} in this workspace</span></div><button className="danger-outline-button" onClick={() => void clearHistory()}><Icon name="trash" size={14}/> Clear history</button></div><div className="data-disclosure"><Icon name="lock" size={15}/><span>Chats and memories are stored in this app’s PostgreSQL database. Cloud providers and Tavily receive content only when you select those services and send a request. Screen captures require a separate confirmation and are not stored by BHRAMA.</span></div><div className="extension-row">
  <div className="extension-mark"><Icon name="globe" size={17}/></div>
  <div className="extension-copy">
    <strong>Chrome Extension (Manifest V3)</strong>
    <span>Install the floating assistant, side panel, and webpage tools into Google Chrome.</span>
    <div style={{ marginTop: "8px", display: "flex", gap: "8px", alignItems: "center" }}>
      <a href="/api/download-extension" download="BHRAMA_Chrome_Extension.zip" className="primary-button" style={{ display: "inline-flex", textDecoration: "none", alignItems: "center", gap: "6px" }}>
        <Icon name="down" size={14}/> Download Chrome Extension (.zip)
      </a>
    </div>
  </div>
  <span className="extension-tag">MANIFEST V3</span>
</div>
<div className="shortcut-row"><span className="shortcut-key">Chrome</span><span className="shortcut-plus">→</span><span className="shortcut-key">chrome://extensions</span><span className="shortcut-plus">→</span><span className="shortcut-key">Developer mode</span><span className="shortcut-plus">→</span><span className="shortcut-key">Load unpacked</span><span>Select the compiled extension folder containing manifest.json</span></div><div className="shortcut-row"><span className="shortcut-key">Ctrl</span><span className="shortcut-plus">+</span><span className="shortcut-key">Alt</span><span className="shortcut-plus">+</span><span className="shortcut-key">B</span><span>Focus chat while this BHRAMA tab is open</span></div></div>

                <div className="settings-footer"><span><span className="mini-orb"></span> BHRAMA Personal AI <i>·</i> 0.1.0</span><span>Built for thoughtful work.</span></div>
              </div>
            )}
          </section>

          {view === "chat" && <aside className="insight-panel">
            <div className="insight-heading"><div><span>AT A GLANCE</span><h2>Workspace pulse</h2></div><button className="icon-button" title="Refresh service status" onClick={() => void refreshStatus()}><Icon name="activity" size={15}/></button></div>
            <div className={`local-model-card ${localReady ? "is-running" : "is-offline"}`}><div className="local-card-top"><div className="local-orb"><span></span><i></i></div><div><span className="local-card-label">LOCAL AI</span><strong>{localReady ? "Ready when you are" : "Waiting for Ollama"}</strong></div><span className={`local-status-indicator ${localReady ? "ready" : ""}`}></span></div><p>{localReady ? `${status?.ollama.models.length ?? 0} model${status?.ollama.models.length === 1 ? "" : "s"} available on this machine.` : "Start Ollama to chat privately on this machine."}</p>{!localReady && <button className="local-help-button" onClick={() => setView("settings")}>Check setup <Icon name="arrow" size={13}/></button>}</div>
            <div className="insight-block"><div className="insight-block-heading"><span>PROVIDERS</span><button onClick={() => setView("settings")}>Manage <Icon name="arrow" size={12}/></button></div><div className="provider-health-list">{PROVIDERS.map((item) => { const info = status?.providers.find((entry) => entry.id === item.id); const healthy = item.id === "ollama" ? localReady : info?.configured ?? false; return <div className="provider-health-row" key={item.id}><span className={`provider-health-icon health-${item.id}`}><Icon name={item.id === "ollama" ? "memory" : "spark"} size={12}/></span><span>{item.short}</span><span className={`health-label ${healthy ? "is-ready" : ""}`}>{item.id === "ollama" ? healthy ? "Online" : "Offline" : healthy ? "Ready" : "Not set"}</span><span className={`health-dot ${healthy ? "is-ready" : ""}`}></span></div>; })}</div></div>
            <div className="insight-divider"></div>
            <div className="insight-block"><div className="insight-block-heading"><span>YOUR SPACE</span><button onClick={() => setView("activity")}>View activity <Icon name="arrow" size={12}/></button></div><div className="workspace-stats"><button onClick={() => setView("memory")}><span className="stat-icon mint"><Icon name="memory" size={15}/></span><span><strong>{memories.length.toString().padStart(2, "0")}</strong><small>memories</small></span><Icon name="chevron" size={14}/></button><button onClick={() => setView("chat")}><span className="stat-icon lilac"><Icon name="message" size={15}/></span><span><strong>{conversations.length.toString().padStart(2, "0")}</strong><small>conversations</small></span><Icon name="chevron" size={14}/></button></div></div>
            {memories.length > 0 && <div className="insight-block memory-preview-block"><div className="insight-block-heading"><span>RECENTLY REMEMBERED</span><button onClick={() => setView("memory")}>All <Icon name="arrow" size={12}/></button></div>{memories.slice(0, 2).map((memory) => <button className="mini-memory" key={memory.id} onClick={() => setView("memory")}><span className="mini-memory-dot"></span><span>{memory.content}</span></button>)}</div>}
            <div className="insight-bottom-card"><div className="insight-bottom-icon"><Icon name="shield" size={15}/></div><div><strong>You’re in control</strong><span>Screen share & app handoffs ask first.</span></div></div>
            <div className="insight-build-label"><span className="online-dot"></span> BHRAMA WORKSPACE <span>·</span> SECURE BY DEFAULT</div>
          </aside>}
        </div>
      </main>

      {floatingWindow && floatingRoot && createPortal(
        <div className="pip-assistant">
          <header className="pip-header">
            <div className="brand-mark pip-brand-mark"><span></span><i></i></div>
            <div className="pip-brand-copy"><strong>BHRAMA</strong><span>ON-SCREEN ASSISTANT</span></div>
            <span className={`pip-provider-dot ${provider === "ollama" ? localReady ? "ready" : "" : currentProviderStatus?.configured ? "ready" : ""}`} title={statusText}></span>
            <button className="pip-close-button" onClick={closeFloatingAssistant} aria-label="Close floating assistant"><Icon name="close" size={16}/></button>
          </header>
          <div className="pip-always-on-top"><span className="pip-live-dot"></span><strong>ALWAYS ON TOP</strong><span>·</span><span>Here when you need a hand</span></div>
          <div className="pip-feed" ref={pipFeedRef} role="log" aria-live="polite">
            {messages.length === 0 ? <div className="pip-empty-state"><div className="welcome-mark pip-welcome-mark"><span></span><i></i><b></b></div><strong>What are you working on?</strong><p>Ask a question, or share a screen when you want BHRAMA to take a look.</p></div> : messages.slice(-8).map((message) => <article className={`pip-turn ${message.role}`} key={message.id}><span className={`pip-turn-mark ${message.role === "assistant" ? "pip-turn-ai" : ""}`}>{message.role === "assistant" ? <span className="mini-orb"></span> : "Y"}</span><div className="pip-turn-copy"><div><strong>{message.role === "assistant" ? "BHRAMA" : "You"}</strong><span>{formatTime(message.createdAt)}</span></div>{message.pending ? <div className="pip-thinking"><i></i><i></i><i></i><span>Thinking…</span></div> : <p>{message.content}</p>}</div></article>)}
            {loading && messages[messages.length - 1]?.role === "user" && <div className="pip-working"><span className="mini-orb"></span> BHRAMA is thinking</div>}
          </div>
          <div className="pip-provider-row">
            <label><span>PROVIDER</span><select value={provider} onChange={(event) => void saveSettings({ provider: event.target.value as ProviderId })}>{PROVIDERS.map((item) => <option key={item.id} value={item.id}>{item.short}</option>)}</select></label>
            <label><span>MODEL</span><select value={model} onChange={(event) => void saveSettings({ model: event.target.value })}>{modelChoices.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
          </div>
          <div className="pip-composer">
            <textarea value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={handleComposerKeyDown} placeholder="Ask BHRAMA…" rows={2} aria-label="Message BHRAMA from floating assistant" disabled={loading}/>
            <div className="pip-composer-actions">
              <button className="pip-screen-button" onClick={() => { setPipConsentMode("analyze"); setPipScreenConsent(true); }} disabled={screenBusy || extractBusy}><Icon name="screen" size={14}/><span>{screenBusy ? "Analyzing" : "Ask screen"}</span></button>
              <button className="pip-screen-button pip-extract-button" onClick={() => { setPipConsentMode("extract"); setPipScreenConsent(true); }} disabled={screenBusy || extractBusy}><Icon name="fileSearch" size={14}/><span>{extractBusy ? "Extracting" : "Extract text"}</span></button>
              <button className="pip-send-button" onClick={() => void sendMessage(undefined, undefined, false)} disabled={!draft.trim() || loading} aria-label="Send floating message"><Icon name="send" size={15}/></button>
            </div>
            {(extractBusy || extractProgress) && <div className="pip-progress-line"><span className="pip-progress-bar" style={{ width: `${Math.max(6, Math.min(100, (extractProgress.match(/(\d+)%/)?.[1] ? Number(extractProgress.match(/(\d+)%/)?.[1]) : 12)))}%` }}></span><span>{extractProgress || "Working…"}</span></div>}
          </div>
          <footer className="pip-footer"><span><Icon name="shield" size={12}/> Screen capture is never automatic.</span><button onClick={() => { setView("chat"); floatingWindow.focus(); }}>Full workspace <Icon name="arrow" size={12}/></button></footer>
          {pipScreenConsent && <div className="pip-consent-overlay" role="dialog" aria-modal="true" aria-label={pipConsentMode === "extract" ? "Confirm screen text extraction" : "Confirm screen analysis"}><div className="pip-consent-card"><span className="pip-consent-icon"><Icon name={pipConsentMode === "extract" ? "fileSearch" : "screen"} size={18}/></span><strong>{pipConsentMode === "extract" ? "Read text from one screen image?" : "Share one screen image?"}</strong><p>{pipConsentMode === "extract"
            ? <>BHRAMA will open your browser’s screen picker. The text is read <b>on your device</b> — the image is never uploaded or saved. Nothing is watched in the background.</>
            : <>BHRAMA will open your browser’s screen picker. One still image goes to <b>{providerInfo.label}</b>; it is not saved. Nothing is watched in the background.</>}</p><span className="pip-consent-warning">Avoid showing passwords or private information.</span><div><button className="pip-cancel-button" onClick={() => { setPipScreenConsent(false); setPipConsentMode("analyze"); }}>Cancel</button><button className="pip-approve-button" disabled={screenBusy || extractBusy} onClick={() => { if (pipConsentMode === "extract") void extractScreenText(floatingWindow); else void captureScreen("Look at my current screen and guide me. Identify the most important visible thing and suggest practical next steps.", floatingWindow); }}>{pipConsentMode === "extract" ? "Choose & extract" : "Choose screen"}</button></div></div></div>}
        </div>,
        floatingRoot,
      )}

      <nav className="mobile-nav" aria-label="Mobile workspace navigation">{[{ id: "chat" as ViewId, icon: "spark", label: "Chat" }, { id: "extract" as ViewId, icon: "fileSearch", label: "Extract" }, { id: "search" as ViewId, icon: "globe", label: "Search" }, { id: "files" as ViewId, icon: "folder", label: "Files" }, { id: "memory" as ViewId, icon: "memory", label: "Memory" }, { id: "settings" as ViewId, icon: "settings", label: "Settings" }].map((item) => <button key={item.id} className={view === item.id ? "active" : ""} onClick={() => setView(item.id)}><Icon name={item.icon} size={18}/><span>{item.label}</span></button>)}</nav>

      {screenConsent && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setScreenConsent(false); }}><section className="consent-modal" role="dialog" aria-modal="true" aria-labelledby="screen-consent-title"><button className="modal-close" onClick={() => setScreenConsent(false)} aria-label="Close"><Icon name="close" size={17}/></button><div className="consent-icon"><Icon name="screen" size={21}/></div><div className="modal-kicker">SCREEN UNDERSTANDING</div><h2 id="screen-consent-title">Share only what you choose.</h2><p>BHRAMA will ask your browser to choose a screen or window. One still image is sent to <strong>{providerInfo.label}</strong> for analysis and is not saved in BHRAMA.</p><div className="consent-warning"><Icon name="shield" size={16}/><span>{provider === "ollama" ? "Ollama keeps the image on your machine when configured locally." : "Your selected cloud provider may process the image on its service."} Avoid sharing passwords, private messages, or sensitive personal details.</span></div><div className="modal-actions"><button className="outline-button" onClick={() => setScreenConsent(false)}>Cancel</button><button className="primary-button" disabled={screenBusy} onClick={() => void captureScreen("Explain what is visible on my screen. Focus on the error, code, diagram, or content that stands out.")}><Icon name="screen" size={15}/> Continue to screen picker</button></div><span className="modal-footnote">Capture begins only after you press continue and select a screen.</span></section></div>}

      {extractConsent && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setExtractConsent(false); }}><section className="consent-modal" role="dialog" aria-modal="true" aria-labelledby="extract-consent-title"><button className="modal-close" onClick={() => setExtractConsent(false)} aria-label="Close"><Icon name="close" size={17}/></button><div className="consent-icon"><Icon name="fileSearch" size={21}/></div><div className="modal-kicker">LOCAL TEXT EXTRACTION</div><h2 id="extract-consent-title">Read text from one screen image.</h2><p>Your browser will ask which screen or window to capture. The text is recognized <strong>inside this browser</strong> — the image is never uploaded, and nothing is watched in the background.</p><div className="consent-warning"><Icon name="shield" size={16}/><span>Avoid capturing passwords, private messages, or other sensitive content. Language data is downloaded once by the OCR engine and cached by your browser.</span></div><div className="modal-actions"><button className="outline-button" onClick={() => setExtractConsent(false)}>Cancel</button><button className="primary-button" disabled={extractBusy} onClick={() => void extractScreenText()}><Icon name="fileSearch" size={15}/> Choose screen & extract</button></div><span className="modal-footnote">Capture begins only after you press continue and select a screen.</span></section></div>}

      {authOpen && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setAuthOpen(false); }}><section className="consent-modal auth-modal" role="dialog" aria-modal="true" aria-labelledby="auth-title"><button className="modal-close" onClick={() => setAuthOpen(false)} aria-label="Close"><Icon name="close" size={17}/></button><div className="consent-icon"><Icon name="shield" size={21}/></div><div className="modal-kicker">BHRAMA ACCOUNT</div><h2 id="auth-title">{authMode === "login" ? "Welcome back." : "Create your workspace."}</h2><p>Sign in to sync conversations, memories, settings and plans to your account — on this site and in the Chrome extension. Your provider keys stay on the server either way.</p><form className="auth-form" onSubmit={(event) => void submitAuth(event)}>{authMode === "register" && (<label className="auth-field"><span>YOUR NAME</span><input value={authName} onChange={(event) => setAuthName(event.target.value)} placeholder="Your name" autoComplete="name" maxLength={120}/></label>)}
                  <label className="auth-field"><span>EMAIL</span><input type="email" value={authEmail} onChange={(event) => setAuthEmail(event.target.value)} placeholder="you@example.com" autoComplete="email" required/></label>
                  <label className="auth-field"><span>PASSWORD</span><input type="password" value={authPassword} onChange={(event) => setAuthPassword(event.target.value)} placeholder={authMode === "register" ? "At least 8 characters" : "Your password"} autoComplete={authMode === "register" ? "new-password" : "current-password"} required minLength={8}/></label>
                  {authError && <div className="error-banner auth-error"><Icon name="close" size={14}/>{authError}</div>}
                  <button className="primary-button auth-submit" disabled={authBusy || !authEmail.trim() || authPassword.length < 8}>{authBusy ? <><span className="mini-loader"></span> Working…</> : <><Icon name="check" size={14}/>{authMode === "login" ? "Sign in" : "Create account"}</>}</button></form>
                <div className="auth-switch"><span>{authMode === "login" ? "New to BHRAMA?" : "Already have an account?"}</span><button onClick={() => { setAuthMode(authMode === "login" ? "register" : "login"); setAuthError(""); }}>{authMode === "login" ? "Create an account" : "Sign in"}</button></div>
                <span className="modal-footnote">Passwords are stored as scrypt hashes. Sessions last 30 days and can be signed out from Settings.</span></section></div>}

      {pendingAction && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setPendingAction(null); }}><section className="consent-modal action-modal" role="dialog" aria-modal="true" aria-labelledby="action-consent-title"><button className="modal-close" onClick={() => setPendingAction(null)} aria-label="Close"><Icon name="close" size={17}/></button><div className="consent-icon action-consent-icon"><Icon name="external" size={20}/></div><div className="modal-kicker">EXPLICIT APPROVAL</div><h2 id="action-consent-title">Request {APP_ACTIONS.find((item) => item.id === pendingAction)?.label}?</h2><p>BHRAMA will ask your browser to hand off this allowlisted link to your operating system. It will not run a command or change files.</p><div className="consent-warning"><Icon name="info" size={16}/><span>The browser or Windows can block this handoff. BHRAMA cannot confirm whether the application opened.</span></div><div className="modal-actions"><button className="outline-button" onClick={() => setPendingAction(null)}>Cancel</button><button className="primary-button" onClick={() => void confirmAction()}>I approve this handoff <Icon name="arrow" size={15}/></button></div></section></div>}

      {toast && <div className="toast-message" role="status"><span className="toast-orb"><Icon name="spark" size={14}/></span>{toast}<button onClick={() => setToast("")} aria-label="Dismiss"><Icon name="close" size={14}/></button></div>}
      <span className="sr-only" aria-live="polite">{ready ? "BHRAMA workspace ready" : "Loading BHRAMA workspace"}</span>
    </div>
  );
}

function activityIcon(action: string) {
  if (action.toLowerCase().includes("search")) return "globe";
  if (action.toLowerCase().includes("memory")) return "memory";
  if (action.toLowerCase().includes("file")) return "file";
  if (action.toLowerCase().includes("screen")) return "screen";
  if (action.toLowerCase().includes("voice")) return "volume";
  if (action.toLowerCase().includes("handoff")) return "external";
  return "spark";
}

function searchResultsFooter(show: boolean, onClick: () => void) {
  if (!show) return null;
  return <div className="search-use-results"><div><span className="search-use-icon"><Icon name="spark" size={15}/></span><span><strong>Want to go deeper?</strong><small>Ask BHRAMA to synthesize these sources.</small></span></div><button className="outline-button" onClick={onClick}>Bring into chat <Icon name="arrow" size={14}/></button></div>;
}
