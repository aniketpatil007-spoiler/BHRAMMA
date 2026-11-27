import { desc } from "drizzle-orm";
import { db } from "@/db";
import { agentRuns } from "@/db/schema";
import { writeActivity } from "@/lib/activity";
import type { PlanStep } from "@/lib/agent-engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const runs = await db.select().from(agentRuns).orderBy(desc(agentRuns.createdAt)).limit(30);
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

export async function DELETE() {
  try {
    await db.delete(agentRuns);
    await writeActivity("Plans cleared", "All saved agent plans were deleted.");
    return Response.json({ ok: true });
  } catch {
    return Response.json({ error: "Saved plans could not be cleared." }, { status: 500 });
  }
}
