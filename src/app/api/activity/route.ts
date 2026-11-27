import { desc } from "drizzle-orm";
import { db } from "@/db";
import { activityLogs } from "@/db/schema";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const activity = await db.select().from(activityLogs).orderBy(desc(activityLogs.createdAt)).limit(80);
    return Response.json({ activity });
  } catch {
    return Response.json({ activity: [], error: "Activity history is unavailable." }, { status: 503 });
  }
}
