import { desc, eq } from "drizzle-orm";
import { NextRequest } from "next/server";
import { db } from "@/db";
import { activityLogs, conversations, messages } from "@/db/schema";
import { writeActivity } from "@/lib/activity";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const rows = await db.select().from(conversations).orderBy(desc(conversations.updatedAt)).limit(30);
    const items = await Promise.all(
      rows.map(async (row) => {
        const [last] = await db
          .select({ content: messages.content, role: messages.role, createdAt: messages.createdAt })
          .from(messages)
          .where(eq(messages.conversationId, row.id))
          .orderBy(desc(messages.createdAt))
          .limit(1);
        return { ...row, preview: last?.content ?? "No messages yet", lastRole: last?.role ?? null };
      }),
    );
    return Response.json({ conversations: items });
  } catch {
    return Response.json({ conversations: [], error: "Conversation history is unavailable." }, { status: 503 });
  }
}

export async function DELETE(request: NextRequest) {
  const id = request.nextUrl.searchParams.get("id");
  try {
    if (id) {
      await db.delete(conversations).where(eq(conversations.id, id));
      await writeActivity("Conversation deleted", "One conversation was removed.");
    } else {
      await db.delete(conversations);
      await db.delete(activityLogs).where(eq(activityLogs.action, "AI chat"));
      await writeActivity("Chat history cleared", "All conversations were removed.");
    }
    return Response.json({ ok: true });
  } catch {
    return Response.json({ error: "Conversation history could not be changed." }, { status: 500 });
  }
}
