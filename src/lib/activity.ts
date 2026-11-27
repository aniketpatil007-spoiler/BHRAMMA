import { db } from "@/db";
import { activityLogs } from "@/db/schema";

export async function writeActivity(
  action: string,
  details: string,
  status: "completed" | "blocked" | "pending" = "completed",
) {
  try {
    await db.insert(activityLogs).values({
      action: action.slice(0, 120),
      details: details.slice(0, 1600),
      status,
    });
  } catch {
    // Activity logging must never reveal provider credentials or block a safe action.
  }
}
