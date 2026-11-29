import { and, eq } from "drizzle-orm";
import { NextRequest } from "next/server";
import { db } from "@/db";
import { agentRuns } from "@/db/schema";
import { writeActivity } from "@/lib/activity";
import { authUserFromRequest, userScope } from "@/lib/auth";
import { approvePlan, executePlan, type PlanStep } from "@/lib/agent-engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID_PATTERN.test(id)) return Response.json({ error: "Plan not found." }, { status: 404 });
  const user = await authUserFromRequest(request);
  try {
    const [run] = await db
      .select()
      .from(agentRuns)
      .where(and(eq(agentRuns.id, id), userScope(agentRuns.userId, user)))
      .limit(1);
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
  const user = await authUserFromRequest(request);
  let body: { action?: unknown; approved?: unknown; documentText?: unknown; documentName?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return Response.json({ error: "The request body must be valid JSON." }, { status: 400 });
  }
  const action = body.action === "execute" ? "execute" : "approve";

  const [run] = await db.select().from(agentRuns).where(and(eq(agentRuns.id, id), userScope(agentRuns.userId, user))).limit(1);
  if (!run) return Response.json({ error: "Plan not found." }, { status: 404 });

  if (action === "approve") {
    if (body.approved !== true) {
      return Response.json({ error: "Explicit approval is required before a plan can run." }, { status: 409 });
    }
    const result = await approvePlan(id);
    if ("error" in result) return Response.json(result, { status: 404 });
    await writeActivity("Plan approved", `User approved plan “${run.goal.slice(0, 80)}”.`, "completed", user?.id ?? null);
    return Response.json({ ok: true, status: "approved" });
  }

  if (run.approved !== "true") return Response.json({ error: "Approve this plan before running it." }, { status: 409 });

  const result = await executePlan(id, {
    documentText: typeof body.documentText === "string" ? body.documentText.slice(0, 32000) : undefined,
    documentName: typeof body.documentName === "string" ? body.documentName.slice(0, 180) : undefined,
    userId: user?.id ?? null,
  });
  if ("error" in result) return Response.json(result, { status: 409 });
  await writeActivity("Agent plan executed", `Plan finished with status ${result.status}.`, "completed", user?.id ?? null);
  return Response.json(result);
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID_PATTERN.test(id)) return Response.json({ error: "Plan not found." }, { status: 404 });
  const user = await authUserFromRequest(request);
  try {
    await db.delete(agentRuns).where(and(eq(agentRuns.id, id), userScope(agentRuns.userId, user)));
    await writeActivity("Plan deleted", "One agent plan was deleted.", "completed", user?.id ?? null);
    return Response.json({ ok: true });
  } catch {
    return Response.json({ error: "The plan could not be deleted." }, { status: 500 });
  }
}
