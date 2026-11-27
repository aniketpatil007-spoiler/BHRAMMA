import { NextRequest } from "next/server";
import { writeActivity } from "@/lib/activity";
import { PROVIDERS, type ProviderId } from "@/lib/assistant-prompt";
import { clearCredential, credentialStatuses, saveCredential } from "@/lib/credentials";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function isProvider(value: unknown): value is ProviderId {
  return typeof value === "string" && (PROVIDERS as readonly string[]).includes(value);
}

export async function GET() {
  try {
    const statuses = await credentialStatuses(PROVIDERS.filter((provider) => provider !== "ollama"));
    return Response.json({
      credentials: statuses,
      // Ollama needs no API key; its readiness is reported by /api/status.
      note: "Keys are encrypted at rest with AES-256-GCM and are never returned in full.",
    });
  } catch {
    return Response.json({ credentials: [], error: "Credential storage is unavailable." }, { status: 503 });
  }
}

export async function POST(request: NextRequest) {
  let body: { provider?: unknown; key?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return Response.json({ error: "The request body must be valid JSON." }, { status: 400 });
  }

  const provider = body.provider;
  if (!isProvider(provider) || provider === "ollama") {
    return Response.json({ error: "Choose a provider that uses an API key." }, { status: 400 });
  }
  const key = typeof body.key === "string" ? body.key.trim() : "";
  if (!key) return Response.json({ error: "Paste an API key first." }, { status: 400 });
  if (key.length < 8 || key.length > 500) {
    return Response.json({ error: "That does not look like a valid API key." }, { status: 400 });
  }

  try {
    const result = await saveCredential(provider, key);
    if (!result.ok) return Response.json({ error: result.error }, { status: 500 });
    await writeActivity("Credential saved", `An API key for ${provider} was stored encrypted (${result.masked}).`);
    return Response.json({ ok: true, provider, masked: result.masked });
  } catch {
    return Response.json({ error: "The key could not be stored." }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  const provider = request.nextUrl.searchParams.get("provider");
  if (!isProvider(provider) || provider === "ollama") {
    return Response.json({ error: "Choose a provider that uses an API key." }, { status: 400 });
  }
  try {
    await clearCredential(provider);
    await writeActivity("Credential removed", `The stored API key for ${provider} was deleted.`);
    return Response.json({ ok: true });
  } catch {
    return Response.json({ error: "The key could not be removed." }, { status: 500 });
  }
}
