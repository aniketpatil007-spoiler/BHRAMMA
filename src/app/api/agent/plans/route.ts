import { desc } from "drizzle-orm";
import { NextRequest } from "next/server";
import { db } from "@/db";
import { agentRuns } from "@/db/schema";
import { writeActivity } from "@/lib/activity";
import { authUserFromRequest, userScope } from "@/lib/auth";
import type { PlanStep } from "@/lib/agent-engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const user = await authUserFromRequest(request);
  try {
    const runs = await db
      .select()
      .from(agentRuns)
      .where(userScope(agentRuns.userId, user))
      .orderBy(desc(agentRuns.createdAt))
      .limit(30);
    return Response.json({
      plans: runs.map((run) => {
        let steps: PlanStep[] = [];
        try {
          steps = JSON.parse(run.plan) as PlanStep[];
        } catch {
          steps = [];
        }
        return {
          id: run.id,
          agentKey: run.agentKey,
          goal: run.goal,
          risk: run.risk,
          status: run.status,
          approved: run.approved === "true",
          result: run.result,
          steps,
          createdAt: run.createdAt,
          updatedAt: run.updatedAt,
        };
      }),
    });
  } catch {
    return Response.json({ plans: [], error: "Saved plans could not be loaded." }, { status: 503 });
  }
}

export async function DELETE(request: NextRequest) {
  const user = await authUserFromRequest(request);
  try {
    await db.delete(agentRuns).where(userScope(agentRuns.userId, user));
    await writeActivity("Plans cleared", "All saved agent plans were deleted.", "completed", user?.id ?? null);
    return Response.json({ ok: true });
  } catch {
    return Response.json({ error: "Saved plans could not be cleared." }, { status: 500 });
  }
}
