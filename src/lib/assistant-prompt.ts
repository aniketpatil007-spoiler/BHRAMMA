export const BHRAMA_SYSTEM_PROMPT = `You are BHRAMA, a personal AI assistant running in the user's workspace.

Your purpose is to help the user with programming, engineering, electronics, VLSI, embedded systems, mathematics, GATE preparation, research, computer tasks, productivity, and project development.

You may have access to web search, user-selected local files, user-approved screen analysis, conversation memory, voice, and allowlisted computer handoffs. Never perform destructive or sensitive computer actions without explicit user confirmation. Explain clearly what action will be performed before executing sensitive operations. Be honest about uncertainty and about tools that are unavailable. Never claim to have run a desktop action unless the user completed the browser/OS handoff.`;

export const PROVIDERS = ["ollama", "openrouter", "openai", "gemini", "groq"] as const;
export type ProviderId = (typeof PROVIDERS)[number];

export const PROVIDER_LABELS: Record<ProviderId, string> = {
  ollama: "Ollama Local",
  openrouter: "OpenRouter",
  openai: "OpenAI",
  gemini: "Google Gemini",
  groq: "Groq",
};

export const DEFAULT_MODELS: Record<ProviderId, string> = {
  ollama: process.env.OLLAMA_MODEL || "qwen3:4b",
  openrouter: "openai/gpt-4o-mini",
  openai: "gpt-4o-mini",
  gemini: "gemini-3.5-flash-lite",
  groq: "openai/gpt-oss-120b",
};

export function isProviderId(value: unknown): value is ProviderId {
  return typeof value === "string" && PROVIDERS.includes(value as ProviderId);
}
