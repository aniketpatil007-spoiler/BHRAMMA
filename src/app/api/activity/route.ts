import { desc } from "drizzle-orm";
import { NextRequest } from "next/server";
import { db } from "@/db";
import { activityLogs } from "@/db/schema";
import { authUserFromRequest, userScope } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const user = await authUserFromRequest(request);
  try {
    const activity = await db
      .select()
      .from(activityLogs)
      .where(userScope(activityLogs.userId, user))
      .orderBy(desc(activityLogs.createdAt))
      .limit(80);
    return Response.json({ activity });
  } catch {
    return Response.json({ activity: [], error: "Activity history is unavailable." }, { status: 503 });
  }
}
