import { and, desc, eq } from "drizzle-orm";
import { NextRequest } from "next/server";
import { db } from "@/db";
import { extractions } from "@/db/schema";
import { authUserFromRequest, userScope } from "@/lib/auth";
import { writeActivity } from "@/lib/activity";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SOURCES = new Set(["screen", "image", "document", "chat"]);
const LANGUAGES = new Set(["eng", "hin", "eng+hin", "spa", "fra", "deu"]);

export async function GET(request: NextRequest) {
  const user = await authUserFromRequest(request);
  try {
    const rows = await db
      .select()
      .from(extractions)
      .where(userScope(extractions.userId, user))
      .orderBy(desc(extractions.createdAt))
      .limit(60);
    return Response.json({
      extractions: rows.map((row) => ({ ...row, preview: row.content.slice(0, 260) })),
    });
  } catch {
    return Response.json({ extractions: [], error: "Extraction history is unavailable." }, { status: 503 });
  }
}

export async function POST(request: NextRequest) {
  const user = await authUserFromRequest(request);
  let body: { content?: unknown; source?: unknown; label?: unknown; language?: unknown; confidence?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return Response.json({ error: "The request body must be valid JSON." }, { status: 400 });
  }

  const content = typeof body.content === "string" ? body.content.trim().slice(0, 120_000) : "";
  if (!content) return Response.json({ error: "There is no extracted text to save." }, { status: 400 });
  const source = typeof body.source === "string" && SOURCES.has(body.source) ? body.source : "screen";
  const label = typeof body.label === "string" && body.label.trim()
    ? body.label.trim().slice(0, 180)
    : `${source.charAt(0).toUpperCase()}${source.slice(1)} extraction`;
  const language = typeof body.language === "string" && LANGUAGES.has(body.language) ? body.language : "eng";
  const confidence = typeof body.confidence === "number" && Number.isFinite(body.confidence)
    ? `${Math.round(body.confidence)}%`
    : null;

  try {
    const [saved] = await db.insert(extractions).values({
      userId: user?.id ?? null,
      source,
      label,
      content,
      language,
      confidence,
      characters: String(content.length),
    }).returning();
    await writeActivity("Text extracted", `Saved ${content.length.toLocaleString()} characters from a ${source} source.`, "completed", user?.id ?? null);
    return Response.json({ extraction: { ...saved, preview: saved.content.slice(0, 260) } }, { status: 201 });
  } catch {
    return Response.json({ error: "The extraction could not be saved." }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  const user = await authUserFromRequest(request);
  const id = request.nextUrl.searchParams.get("id");
  const clear = request.nextUrl.searchParams.get("all") === "true";
  if (!id && !clear) return Response.json({ error: "Choose an extraction to delete or explicitly clear all." }, { status: 400 });
  try {
    if (id) await db.delete(extractions).where(and(eq(extractions.id, id), userScope(extractions.userId, user)));
    else await db.delete(extractions).where(userScope(extractions.userId, user));
    await writeActivity(id ? "Extraction deleted" : "Extractions cleared", id ? "One saved extraction was deleted." : "All saved extractions were deleted.", "completed", user?.id ?? null);
    return Response.json({ ok: true });
  } catch {
    return Response.json({ error: "The extraction could not be deleted." }, { status: 500 });
  }
}
