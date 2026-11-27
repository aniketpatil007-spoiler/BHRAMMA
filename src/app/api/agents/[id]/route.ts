import { eq } from "drizzle-orm";
import { NextRequest } from "next/server";
import { db } from "@/db";
import { agents as agentsTable } from "@/db/schema";
import { writeActivity } from "@/lib/activity";
import {
  BUILTIN_AGENTS,
  isAccent,
  listAgents,
  normalizeModel,
  normalizeProvider,
  parseQuickPrompts,
} from "@/lib/agents";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const builtin = BUILTIN_AGENTS.find((agent) => agent.id === id);
  if (builtin) return Response.json({ agent: builtin });
  if (!UUID_PATTERN.test(id)) return Response.json({ error: "Agent not found." }, { status: 404 });
  try {
    const [row] = await db.select().from(agentsTable).where(eq(agentsTable.id, id)).limit(1);
    if (!row) return Response.json({ error: "Agent not found." }, { status: 404 });
    const all = await listAgents();
    return Response.json({ agent: all.find((item) => item.id === id) ?? null });
  } catch {
    return Response.json({ error: "The agent could not be loaded." }, { status: 503 });
  }
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID_PATTERN.test(id)) return Response.json({ error: "Built-in agents cannot be edited. Duplicate one to customize it." }, { status: 403 });

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "The request body must be valid JSON." }, { status: 400 });
  }

  const patch: Partial<typeof agentsTable.$inferInsert> = {};
  if (typeof body.name === "string") {
    const name = body.name.trim().slice(0, 80);
    if (!name) return Response.json({ error: "The agent name cannot be empty." }, { status: 400 });
    patch.name = name;
  }
  if (typeof body.description === "string") patch.description = body.description.trim().slice(0, 240);
  if (typeof body.systemPrompt === "string") {
    const systemPrompt = body.systemPrompt.trim().slice(0, 6000);
    if (!systemPrompt) return Response.json({ error: "Agent instructions cannot be empty." }, { status: 400 });
    patch.systemPrompt = systemPrompt;
  }
  if ("provider" in body) patch.provider = normalizeProvider(body.provider);
  if ("model" in body) patch.model = normalizeModel(body.model);
  if (isAccent(body.accent)) patch.accent = body.accent;
  if ("quickPrompts" in body) patch.quickPrompts = parseQuickPrompts(body.quickPrompts).join("\n");
  const capabilities = body.capabilities as Record<string, unknown> | undefined;
  if (capabilities && typeof capabilities === "object") {
    if (typeof capabilities.webSearch === "boolean") patch.allowWebSearch = capabilities.webSearch;
    if (typeof capabilities.files === "boolean") patch.allowFiles = capabilities.files;
    if (typeof capabilities.screen === "boolean") patch.allowScreen = capabilities.screen;
    if (typeof capabilities.memory === "boolean") patch.allowMemory = capabilities.memory;
  }
  if (Object.keys(patch).length === 0) return Response.json({ error: "No valid agent changes were provided." }, { status: 400 });
  patch.updatedAt = new Date();

  try {
    const [updated] = await db.update(agentsTable).set(patch).where(eq(agentsTable.id, id)).returning();
    if (!updated) return Response.json({ error: "Agent not found." }, { status: 404 });
    await writeActivity("AI agent updated", `Updated the custom agent “${updated.name}”.`);
    const all = await listAgents();
    return Response.json({ agent: all.find((item) => item.id === id) ?? null });
  } catch {
    return Response.json({ error: "The agent could not be updated." }, { status: 500 });
  }
}

export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID_PATTERN.test(id)) return Response.json({ error: "Built-in agents cannot be deleted." }, { status: 403 });
  try {
    const [deleted] = await db.delete(agentsTable).where(eq(agentsTable.id, id)).returning({ name: agentsTable.name });
    if (!deleted) return Response.json({ error: "Agent not found." }, { status: 404 });
    await writeActivity("AI agent deleted", `Removed the custom agent “${deleted.name}”.`);
    return Response.json({ ok: true });
  } catch {
    return Response.json({ error: "The agent could not be deleted." }, { status: 500 });
  }
}
