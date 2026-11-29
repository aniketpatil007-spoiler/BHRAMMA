import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { conversations, messages } from "@/db/schema";
import { authUserFromRequest, userScope } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID_PATTERN.test(id)) return Response.json({ error: "Conversation not found." }, { status: 404 });
  const user = await authUserFromRequest(request);
  try {
    const [conversation] = await db
      .select()
      .from(conversations)
      .where(and(eq(conversations.id, id), userScope(conversations.userId, user)))
      .limit(1);
    if (!conversation) return Response.json({ error: "Conversation not found." }, { status: 404 });
    const items = await db
      .select({ id: messages.id, role: messages.role, content: messages.content, createdAt: messages.createdAt })
      .from(messages)
      .where(eq(messages.conversationId, id))
      .orderBy(asc(messages.createdAt))
      .limit(100);
    return Response.json({ conversation, messages: items });
  } catch {
    return Response.json({ error: "Conversation could not be loaded." }, { status: 503 });
  }
}
