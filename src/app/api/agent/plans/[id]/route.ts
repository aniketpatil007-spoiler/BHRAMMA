import { eq } from "drizzle-orm";
import { NextRequest } from "next/server";
import { db } from "@/db";
import { agentRuns } from "@/db/schema";
import { writeActivity } from "@/lib/activity";
import { approvePlan, executePlan, type PlanStep } from "@/lib/agent-engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID_PATTERN.test(id)) return Response.json({ error: "Plan not found." }, { status: 404 });
  try {
    const [run] = await db.select().from(agentRuns).where(eq(agentRuns.id, id)).limit(1);
    if (!run) return Response.json({ error: "Plan not found." }, { status: 404 });
    let steps: PlanStep[] = [];
    try {
      steps = JSON.parse(run.plan) as PlanStep[];
    } catch {
      steps = [];
    }
    return Response.json({ id: run.id, goal: run.goal, agentKey: run.agentKey, risk: run.risk, status: run.status, approved: run.approved === "true", result: run.result, steps, createdAt: run.createdAt });
  } catch {
    return Response.json({ error: "The plan could not be loaded." }, { status: 503 });
  }
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID_PATTERN.test(id)) return Response.json({ error: "Plan not found." }, { status: 404 });

  let body: { action?: unknown; approved?: unknown; documentText?: unknown; documentName?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return Response.json({ error: "The request body must be valid JSON." }, { status: 400 });
  }
  const action = body.action === "execute" ? "execute" : "approve";

  if (action === "approve") {
    if (body.approved !== true) {
      return Response.json({ error: "Explicit approval is required before a plan can run." }, { status: 409 });
    }
    const result = await approvePlan(id);
    if ("error" in result) return Response.json(result, { status: 404 });
    return Response.json({ ok: true, status: "approved" });
  }

  const [run] = await db.select({ approved: agentRuns.approved }).from(agentRuns).where(eq(agentRuns.id, id)).limit(1);
  if (!run) return Response.json({ error: "Plan not found." }, { status: 404 });
  if (run.approved !== "true") return Response.json({ error: "Approve this plan before running it." }, { status: 409 });

  const result = await executePlan(id, {
    documentText: typeof body.documentText === "string" ? body.documentText.slice(0, 32000) : undefined,
    documentName: typeof body.documentName === "string" ? body.documentName.slice(0, 180) : undefined,
  });
  if ("error" in result) return Response.json(result, { status: 409 });
  await writeActivity("Agent plan executed", `Plan finished with status ${result.status}.`);
  return Response.json(result);
}

export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID_PATTERN.test(id)) return Response.json({ error: "Plan not found." }, { status: 404 });
  try {
    await db.delete(agentRuns).where(eq(agentRuns.id, id));
    await writeActivity("Plan deleted", "One agent plan was deleted.");
    return Response.json({ ok: true });
  } catch {
    return Response.json({ error: "The plan could not be deleted." }, { status: 500 });
  }
}
