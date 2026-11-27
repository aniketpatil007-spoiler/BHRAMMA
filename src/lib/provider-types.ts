export type ToolCall = { id: string; name: string; arguments: Record<string, unknown> };

export type ProviderMessage =
  | { role: "user"; content: string }
  | { role: "assistant"; content: string; toolCalls?: ToolCall[] }
  | { role: "tool"; content: string; toolCallId: string; name: string };

export type VisionImage = { data: string; mimeType: string };

export type ToolParameter = {
  type: "object";
  properties: Record<string, { type: string; description?: string; enum?: string[] }>;
  required?: string[];
};

export type ToolSpec = {
  type: "function";
  function: { name: string; description: string; parameters: ToolParameter };
};

export function stringArg(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

export function safeJsonArgs(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  return {};
}
