import {
  DEFAULT_MODELS,
  PROVIDER_LABELS,
  type ProviderId,
} from "@/lib/assistant-prompt";
import { resolveProviderKey } from "@/lib/credentials";
import {
  safeJsonArgs,
  type ProviderMessage,
  type ToolCall,
  type ToolSpec,
  type VisionImage,
} from "@/lib/provider-types";

export type { ProviderMessage, ToolCall, ToolSpec, VisionImage };

export class ProviderError extends Error {
  constructor(
    message: string,
    public readonly status = 503,
  ) {
    super(message);
    this.name = "ProviderError";
  }
}

const FALLBACK_ORDER: Record<ProviderId, ProviderId[]> = {
  ollama: ["openrouter", "groq", "gemini", "openai"],
  openrouter: ["groq", "gemini", "openai", "ollama"],
  groq: ["openrouter", "gemini", "openai", "ollama"],
  gemini: ["openrouter", "openai", "groq", "ollama"],
  openai: ["openrouter", "gemini", "groq", "ollama"],
};

/** Synchronous check for a key in the environment only (used for fast paths). */
export function envProviderConfigured(provider: ProviderId) {
  if (provider === "ollama") return true;
  const key = envProviderKey(provider);
  return Boolean(key && key.trim());
}

/**
 * Full readiness check, including the encrypted credential vault. Awaited before
 * a provider is offered to the model or shown as ready in the UI.
 */
export async function providerReady(provider: ProviderId) {
  if (provider === "ollama") return true;
  return Boolean(await resolveProviderKey(provider));
}

/** Resolves the usable key for a provider: environment first, then vault. */
export async function getProviderCredential(provider: ProviderId) {
  if (provider === "ollama") return null;
  return resolveProviderKey(provider);
}

function envProviderKey(provider: ProviderId) {
  if (provider === "openrouter") return process.env.OPENROUTER_API_KEY;
  if (provider === "openai") return process.env.OPENAI_API_KEY;
  if (provider === "gemini") return process.env.GEMINI_API_KEY;
  if (provider === "groq") return process.env.GROQ_API_KEY;
  return undefined;
}

function safeModel(model: string | undefined, provider: ProviderId) {
  const cleaned = (model || DEFAULT_MODELS[provider]).trim().slice(0, 120);
  return cleaned || DEFAULT_MODELS[provider];
}

async function requestJson(url: string, init: RequestInit, provider: ProviderId) {
  let response: Response;
  try {
    response = await fetch(url, { ...init, signal: AbortSignal.timeout(120_000) });
  } catch (error) {
    if (provider === "ollama") {
      throw new ProviderError("Ollama is not running.\n\nStart Ollama and try again.");
    }
    if (error instanceof Error && error.name === "TimeoutError") {
      throw new ProviderError(`${PROVIDER_LABELS[provider]} timed out. Please try again.`);
    }
    throw new ProviderError(`Could not reach ${PROVIDER_LABELS[provider]}. Please try again.`);
  }

  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new ProviderError(`${PROVIDER_LABELS[provider]} authentication failed. Check its server-side API key.`, 502);
    }
    if (response.status === 402) {
      throw new ProviderError(`${PROVIDER_LABELS[provider]} has no available credit for this request.`, 502);
    }
    if (response.status === 429) {
      throw new ProviderError(`${PROVIDER_LABELS[provider]} is rate limited. Try again shortly.`, 429);
    }
    if (response.status === 404) {
      throw new ProviderError(`The selected model was not found at ${PROVIDER_LABELS[provider]}. Check the model name.`, 400);
    }
    throw new ProviderError(`${PROVIDER_LABELS[provider]} returned an error (${response.status}).`, 502);
  }

  try {
    return (await response.json()) as Record<string, unknown>;
  } catch {
    throw new ProviderError(`${PROVIDER_LABELS[provider]} returned an unreadable response.`, 502);
  }
}

type RawToolCall = { id?: string; function?: { name?: string; arguments?: unknown } };

function normalizeToolCalls(raw: unknown): ToolCall[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item, index) => {
      const call = item as RawToolCall;
      const name = call.function?.name;
      if (!name) return null;
      return {
        id: call.id || `call_${Date.now()}_${index}`,
        name,
        arguments: safeJsonArgs(call.function?.arguments),
      } satisfies ToolCall;
    })
    .filter((call): call is ToolCall => call !== null)
    .slice(0, 6);
}

function openAiStyleMessages(systemPrompt: string, messages: ProviderMessage[], image?: VisionImage) {
  const lastUserIndex = messages.map((item) => item.role).lastIndexOf("user");
  return [
    { role: "system", content: systemPrompt },
    ...messages.map((item, index) => {
      if (item.role === "tool") return { role: "tool", tool_call_id: item.toolCallId, content: item.content };
      const attachImage = Boolean(image) && index === lastUserIndex && item.role === "user";
      const toolCalls = item.role === "assistant" && item.toolCalls?.length
        ? {
            tool_calls: item.toolCalls.map((call) => ({
              id: call.id,
              type: "function",
              function: { name: call.name, arguments: JSON.stringify(call.arguments) },
            })),
          }
        : {};
      return {
        role: item.role,
        content: attachImage
          ? [
              { type: "text", text: item.content },
              { type: "image_url", image_url: { url: `data:${image?.mimeType};base64,${image?.data}` } },
            ]
          : item.content,
        ...toolCalls,
      };
    }),
  ];
}

function geminiContents(messages: ProviderMessage[], image?: VisionImage) {
  const lastUserIndex = messages.map((item) => item.role).lastIndexOf("user");
  return messages.map((item, index) => {
    if (item.role === "tool") {
      return {
        role: "user",
        parts: [{ functionResponse: { name: item.name, response: { result: item.content } } }],
      };
    }
    if (item.role === "assistant") {
      const parts: unknown[] = item.content ? [{ text: item.content }] : [];
      for (const call of item.toolCalls ?? []) parts.push({ functionCall: { name: call.name, args: call.arguments } });
      return { role: "model", parts };
    }
    const parts: unknown[] = [{ text: item.content }];
    if (image && index === lastUserIndex) parts.push({ inlineData: { mimeType: image.mimeType, data: image.data } });
    return { role: "user", parts };
  });
}

function geminiDeclarations(tools: ToolSpec[]) {
  return tools.map((tool) => {
    const hasProperties = Object.keys(tool.function.parameters.properties ?? {}).length > 0;
    return {
      name: tool.function.name,
      description: tool.function.description,
      ...(hasProperties ? { parameters: { type: "OBJECT", properties: tool.function.parameters.properties, required: tool.function.parameters.required ?? [] } } : {}),
    };
  });
}

async function callProvider(
  provider: ProviderId,
  model: string,
  systemPrompt: string,
  messages: ProviderMessage[],
  image?: VisionImage,
  tools?: ToolSpec[],
  toolChoice: "auto" | "required" = "auto",
) {
  const finalModel = safeModel(model, provider);
  const useTools = Boolean(tools && tools.length > 0);

  if (provider === "ollama") {
    const baseUrl = (process.env.OLLAMA_BASE_URL || "http://localhost:11434").replace(/\/+$/, "");
    const data = await requestJson(
      `${baseUrl}/api/chat`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: finalModel,
          messages: openAiStyleMessages(systemPrompt, messages, image),
          stream: false,
          ...(useTools ? { tools } : {}),
        }),
      },
      provider,
    );
    const message = data.message as { content?: string; tool_calls?: unknown } | undefined;
    return {
      answer: (message?.content ?? "").trim(),
      toolCalls: normalizeToolCalls(message?.tool_calls),
      model: finalModel,
    };
  }

  if (provider === "gemini") {
    const credential = await getProviderCredential(provider);
    const key = credential?.key;
    if (!key) throw new ProviderError("Provider not configured");
    const data = await requestJson(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(finalModel)}:generateContent?key=${encodeURIComponent(key)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: geminiContents(messages, image),
          generationConfig: { temperature: 0.7 },
          ...(useTools
            ? {
                tools: [{ functionDeclarations: geminiDeclarations(tools!) }],
                toolConfig: { functionCallingConfig: { mode: toolChoice === "required" ? "ANY" : "AUTO" } },
              }
            : {}),
        }),
      },
      provider,
    );
    const candidates = data.candidates as Array<{ content?: { parts?: Array<Record<string, unknown>> } }> | undefined;
    const parts = candidates?.[0]?.content?.parts ?? [];
    const answer = parts.map((part) => (typeof part.text === "string" ? part.text : "")).join("\n").trim();
    const toolCalls: ToolCall[] = [];
    parts.forEach((part, index) => {
      const call = part.functionCall as { name?: string; args?: unknown } | undefined;
      if (call?.name) toolCalls.push({ id: `gem_${Date.now()}_${index}`, name: call.name, arguments: safeJsonArgs(call.args) });
    });
    return { answer, toolCalls: toolCalls.slice(0, 6), model: finalModel };
  }

  const credential = await getProviderCredential(provider);
  const key = credential?.key;
  if (!key) throw new ProviderError("Provider not configured");
  const url = provider === "openai"
    ? "https://api.openai.com/v1/chat/completions"
    : provider === "groq"
      ? "https://api.groq.com/openai/v1/chat/completions"
      : "https://openrouter.ai/api/v1/chat/completions";
  const headers: Record<string, string> = { Authorization: `Bearer ${key}`, "Content-Type": "application/json" };
  if (provider === "openrouter") {
    headers["HTTP-Referer"] = process.env.APP_PUBLIC_URL || "http://localhost:3000";
    headers["X-OpenRouter-Title"] = "BHRAMA Personal AI";
  }
  const data = await requestJson(
    url,
    {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: finalModel,
        messages: openAiStyleMessages(systemPrompt, messages, image),
        temperature: 0.7,
        ...(useTools ? { tools, tool_choice: toolChoice } : {}),
      }),
    },
    provider,
  );
  const choices = data.choices as Array<{ message?: { content?: string | Array<{ text?: string }>; tool_calls?: unknown } }> | undefined;
  const content = choices?.[0]?.message?.content;
  const answer = typeof content === "string"
    ? content.trim()
    : Array.isArray(content)
      ? content.map((part) => part.text ?? "").join("\n").trim()
      : "";
  return { answer, toolCalls: normalizeToolCalls(choices?.[0]?.message?.tool_calls), model: finalModel };
}

export async function generateWithFallback(input: {
  provider: ProviderId;
  model: string;
  systemPrompt: string;
  messages: ProviderMessage[];
  image?: VisionImage;
  fallbackEnabled?: boolean;
  tools?: ToolSpec[];
  toolChoice?: "auto" | "required";
}) {
  const order = input.fallbackEnabled
    ? [input.provider, ...FALLBACK_ORDER[input.provider]]
    : [input.provider];
  const readiness = await Promise.all(order.map(async (provider) => ({ provider, ready: await providerReady(provider) })));
  const configured = readiness.filter((item) => item.ready).map((item) => item.provider);
  if (configured.length === 0) {
    throw new ProviderError(
      "No AI provider is configured. Open Settings → AI credentials and paste an API key for at least one provider (or set it in the server environment).",
      503,
    );
  }

  let lastError: ProviderError | undefined;
  for (const provider of configured) {
    try {
      const result = await callProvider(
        provider,
        provider === input.provider ? input.model : DEFAULT_MODELS[provider],
        input.systemPrompt,
        input.messages,
        input.image,
        input.tools,
        input.toolChoice ?? "auto",
      );
      return { ...result, provider, fellBack: provider !== input.provider };
    } catch (error) {
      lastError = error instanceof ProviderError ? error : new ProviderError("The provider request failed. Please try again.");
      if (!input.fallbackEnabled) break;
    }
  }

  throw lastError ?? new ProviderError("Provider not configured");
}
