import { eq } from "drizzle-orm";
import { NextRequest } from "next/server";
import { db } from "@/db";
import { agents as agentsTable } from "@/db/schema";
import { writeActivity } from "@/lib/activity";
import { loadAgents } from "@/lib/agents";
import { TOOL_NAMES } from "@/lib/agent-tools";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const roster = await loadAgents();
    return Response.json({
      agents: roster,
      availableTools: TOOL_NAMES,
    });
  } catch {
    return Response.json({ agents: [], availableTools: TOOL_NAMES, error: "The agent roster could not be loaded." }, { status: 503 });
  }
}

export async function POST(request: NextRequest) {
  let body: { key?: unknown; enabled?: unknown; isDefault?: unknown; systemPrompt?: unknown; focus?: unknown; tools?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return Response.json({ error: "The request body must be valid JSON." }, { status: 400 });
  }

  const key = typeof body.key === "string" ? body.key.trim().slice(0, 60) : "";
  if (!key) return Response.json({ error: "Choose an agent to update." }, { status: 400 });

  try {
    const roster = await loadAgents();
    const target = roster.find((agent) => agent.key === key);
    if (!target) return Response.json({ error: "That agent does not exist." }, { status: 404 });

    const patch: Record<string, string> = {};
    if (typeof body.enabled === "boolean") patch.enabled = String(body.enabled);
    if (typeof body.focus === "string" && body.focus.trim()) patch.focus = body.focus.trim().slice(0, 400);
    if (typeof body.systemPrompt === "string" && body.systemPrompt.trim()) patch.systemPrompt = body.systemPrompt.trim().slice(0, 4000);
    if (Array.isArray(body.tools)) {
      const cleaned = body.tools.filter((tool): tool is string => typeof tool === "string" && TOOL_NAMES.includes(tool));
      if (cleaned.length > 0) patch.tools = Array.from(new Set(cleaned)).join(",");
    }
    if (Object.keys(patch).length === 0 && body.isDefault !== true) {
      return Response.json({ error: "No valid agent changes were provided." }, { status: 400 });
    }

    if (Object.keys(patch).length > 0) {
      await db.update(agentsTable).set({ ...patch, updatedAt: new Date() }).where(eq(agentsTable.key, key));
    }
    if (body.isDefault === true) {
      await db.update(agentsTable).set({ isDefault: "false", updatedAt: new Date() });
      await db.update(agentsTable).set({ isDefault: "true", enabled: "true", updatedAt: new Date() }).where(eq(agentsTable.key, key));
    }

    await writeActivity("Agent configured", `Updated ${target.name}${body.isDefault === true ? " (now default)" : ""}.`);
    return Response.json({ ok: true, agents: await loadAgents() });
  } catch {
    return Response.json({ error: "The agent roster could not be updated." }, { status: 500 });
  }
}
