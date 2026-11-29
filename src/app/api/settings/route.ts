import { eq } from "drizzle-orm";
import { NextRequest } from "next/server";
import { db } from "@/db";
import { settings } from "@/db/schema";
import { DEFAULT_MODELS, isProviderId, PROVIDERS, type ProviderId } from "@/lib/assistant-prompt";
import { userScope } from "@/lib/auth";
import { authUserFromRequest } from "@/lib/auth";
import { providerReady } from "@/lib/providers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Preference order used when the saved provider has no usable key. OpenRouter is
 * checked first because it routes to many models with a single key.
 */
const RESOLUTION_ORDER: ProviderId[] = ["openrouter", "groq", "gemini", "openai", "ollama"];

async function firstReadyProvider(): Promise<{ provider: ProviderId; model: string } | null> {
  for (const provider of RESOLUTION_ORDER) {
    if (await providerReady(provider)) return { provider, model: DEFAULT_MODELS[provider] };
  }
  return null;
}

function defaults() {
  const provider = isProviderId(process.env.DEFAULT_AI_PROVIDER) ? process.env.DEFAULT_AI_PROVIDER : "openrouter";
  return { provider, model: DEFAULT_MODELS[provider], fallbackEnabled: true, voiceEnabled: false };
}

export async function GET(request: NextRequest) {
  try {
    const user = await authUserFromRequest(request);
    const rows = await db
      .select({ key: settings.key, value: settings.value })
      .from(settings)
      .where(userScope(settings.userId, user));
    const values = Object.fromEntries(rows.map((row) => [row.key, row.value]));
    const base = defaults();
    let provider = isProviderId(values.provider) ? values.provider : base.provider;
    let model = (values.model || DEFAULT_MODELS[provider]).slice(0, 120);

    // Self-heal: if the saved provider has no usable key, switch to one that does
    // and persist the correction so the UI stops showing "not configured".
    if (!(await providerReady(provider))) {
      const resolved = await firstReadyProvider();
      if (resolved) {
        provider = resolved.provider;
        model = resolved.model;
        const corrections: Array<[string, string]> = [["provider", provider], ["model", model]];
        for (const [key, value] of corrections) {
          await db
            .insert(settings)
            .values({ key, value, userId: user?.id ?? null })
            .onConflictDoUpdate({ target: [settings.userId, settings.key], set: { value, updatedAt: new Date() } });
        }
      }
    }

    return Response.json({
      provider,
      model,
      fallbackEnabled: values.fallbackEnabled !== "false",
      voiceEnabled: values.voiceEnabled === "true",
      // Tells the UI why a correction happened, without exposing any secret.
      autoResolved: isProviderId(values.provider) && values.provider !== provider,
    });
  } catch {
    return Response.json(defaults());
  }
}

export async function POST(request: NextRequest) {
  const user = await authUserFromRequest(request);
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "The request body must be valid JSON." }, { status: 400 });
  }

  const next: Record<string, string> = {};
  if (isProviderId(body.provider)) next.provider = body.provider;
  if (typeof body.model === "string" && body.model.trim()) next.model = body.model.trim().slice(0, 120);
  if (typeof body.fallbackEnabled === "boolean") next.fallbackEnabled = String(body.fallbackEnabled);
  if (typeof body.voiceEnabled === "boolean") next.voiceEnabled = String(body.voiceEnabled);
  if (Object.keys(next).length === 0) return Response.json({ error: "No valid settings were provided." }, { status: 400 });

  try {
    for (const [key, value] of Object.entries(next)) {
      await db
        .insert(settings)
        .values({ key, value, userId: user?.id ?? null })
        .onConflictDoUpdate({ target: [settings.userId, settings.key], set: { value, updatedAt: new Date() } });
    }
    return Response.json({ ok: true, ...next });
  } catch {
    return Response.json({ error: "Settings could not be saved. Check the database connection." }, { status: 500 });
  }
}
