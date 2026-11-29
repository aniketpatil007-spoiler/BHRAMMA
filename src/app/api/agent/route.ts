import { and, desc, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { db } from "@/db";
import { conversations, messages } from "@/db/schema";
import { writeActivity } from "@/lib/activity";
import { authUserFromRequest, userScope } from "@/lib/auth";
import { runAgentTurn } from "@/lib/agent-engine";
import { DEFAULT_MODELS, isProviderId } from "@/lib/assistant-prompt";
import { ProviderError, type ProviderMessage } from "@/lib/providers";

export const runtime = "nodejs";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function POST(request: NextRequest) {
  let body: {
    message?: unknown; conversationId?: unknown; provider?: unknown; model?: unknown;
    agentKey?: unknown; context?: unknown; documentText?: unknown; documentName?: unknown; fallbackEnabled?: unknown;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return Response.json({ error: "The request body must be valid JSON." }, { status: 400 });
  }

  const userText = typeof body.message === "string" ? body.message.trim().slice(0, 16000) : "";
  if (!userText) return Response.json({ error: "Write a message before sending." }, { status: 400 });

  const provider = isProviderId(body.provider)
    ? body.provider
    : isProviderId(process.env.DEFAULT_AI_PROVIDER) ? process.env.DEFAULT_AI_PROVIDER : "openrouter";
  const model = typeof body.model === "string" ? body.model.trim().slice(0, 120) : DEFAULT_MODELS[provider];
  const agentKey = typeof body.agentKey === "string" ? body.agentKey.trim().slice(0, 60) : "auto";
  const context = typeof body.context === "string" ? body.context.trim().slice(0, 12000) : "";
  const documentText = typeof body.documentText === "string" ? body.documentText.slice(0, 32000) : "";
  const documentName = typeof body.documentName === "string" ? body.documentName.slice(0, 180) : undefined;
  const fallbackEnabled = body.fallbackEnabled !== false;
  const candidateId = typeof body.conversationId === "string" && UUID_PATTERN.test(body.conversationId) ? body.conversationId : undefined;
  const user = await authUserFromRequest(request);

  let conversationId = candidateId;
  try {
    const existing = conversationId
      ? await db
          .select({ id: conversations.id })
          .from(conversations)
          .where(and(eq(conversations.id, conversationId), userScope(conversations.userId, user)))
          .limit(1)
      : [];
    if (!conversationId || existing.length === 0) {
      conversationId = randomUUID();
      await db.insert(conversations).values({
        id: conversationId,
        userId: user?.id ?? null,
        title: userText.replace(/\s+/g, " ").slice(0, 80) || "Agent task",
        provider,
        model,
      });
    }

    const previous = await db
      .select({ role: messages.role, content: messages.content })
      .from(messages)
      .where(eq(messages.conversationId, conversationId))
      .orderBy(desc(messages.createdAt))
      .limit(20);
    const history: ProviderMessage[] = previous
      .reverse()
      .filter((item): item is { role: "user" | "assistant"; content: string } =>
        (item.role === "user" || item.role === "assistant") && typeof item.content === "string")
      .map((item) => ({ role: item.role, content: item.content }));

    await db.insert(messages).values({ conversationId, role: "user", content: userText });

    const result = await runAgentTurn({
      agentKey,
      history,
      userText,
      context,
      documentText,
      documentName,
      userId: user?.id ?? null,
      provider,
      model,
      fallbackEnabled,
    });

    await db.insert(messages).values({ conversationId, role: "assistant", content: result.answer });
    await db.update(conversations).set({ provider: result.provider, model: result.model, updatedAt: new Date() })
      .where(eq(conversations.id, conversationId));
    await writeActivity(
      "Agent turn",
      result.toolTrace.length > 0
        ? `${agentKey} used ${result.toolTrace.map((entry) => `${entry.name} (${entry.status})`).join(", ")}.`
        : `${agentKey} answered without tools.`,
      "completed",
      user?.id ?? null,
    );

    return Response.json({
      conversationId,
      answer: result.answer,
      provider: result.provider,
      model: result.model,
      fellBack: result.fellBack,
      agentKey,
      toolTrace: result.toolTrace,
      pendingApproval: result.pendingApproval,
      planId: result.planId,
    });
  } catch (error) {
    await writeActivity("Agent turn", `Could not complete with ${agentKey}.`, "blocked", user?.id ?? null);
    if (error instanceof ProviderError) return Response.json({ error: error.message, conversationId }, { status: error.status });
    return Response.json({ error: "BHRAMA's agent could not complete this turn. Check the database and provider setup.", conversationId }, { status: 500 });
  }
}
