import { DEFAULT_MODELS, PROVIDER_LABELS, PROVIDERS } from "@/lib/assistant-prompt";
import { credentialStatuses } from "@/lib/credentials";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const baseUrl = (process.env.OLLAMA_BASE_URL || "http://localhost:11434").replace(/\/+$/, "");
  let ollamaRunning = false;
  let ollamaModels: string[] = [];
  try {
    const response = await fetch(`${baseUrl}/api/tags`, { signal: AbortSignal.timeout(1800) });
    if (response.ok) {
      ollamaRunning = true;
      const data = (await response.json()) as { models?: Array<{ name?: string }> };
      ollamaModels = (data.models ?? []).map((model) => model.name).filter((name): name is string => Boolean(name)).slice(0, 30);
    }
  } catch {
    ollamaRunning = false;
  }

  const credentials = await credentialStatuses(PROVIDERS.filter((provider) => provider !== "ollama"));
  const byProvider = new Map(credentials.map((item) => [item.provider, item]));

  const providers = PROVIDERS.map((id) => {
    const credential = byProvider.get(id);
    const configured = id === "ollama" ? true : Boolean(credential?.configured);
    return {
      id,
      label: PROVIDER_LABELS[id],
      configured,
      status: id === "ollama" ? (ollamaRunning ? "running" : "offline") : configured ? "configured" : "not_configured",
      defaultModel: DEFAULT_MODELS[id],
      masked: credential?.masked ?? null,
      origin: credential?.origin ?? null,
    };
  });

  return Response.json({
    providers,
    services: {
      tavily: Boolean(process.env.TAVILY_API_KEY?.trim()),
      elevenlabs: Boolean(process.env.ELEVENLABS_API_KEY?.trim()),
    },
    ollama: { running: ollamaRunning, models: ollamaModels },
    timestamp: new Date().toISOString(),
  });
}
