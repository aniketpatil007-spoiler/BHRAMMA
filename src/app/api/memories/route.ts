import { desc, ilike } from "drizzle-orm";
import { NextRequest } from "next/server";
import { db } from "@/db";
import { memories } from "@/db/schema";
import { writeActivity } from "@/lib/activity";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const categories = new Set(["note", "project", "preference", "study", "idea"]);

export async function GET(request: NextRequest) {
  const query = (request.nextUrl.searchParams.get("q") || "").trim().slice(0, 120);
  try {
    const rows = await db
      .select()
      .from(memories)
      .where(query ? ilike(memories.content, `%${query.replace(/[%_]/g, "\\$&")}%`) : undefined)
      .orderBy(desc(memories.createdAt))
      .limit(100);
    return Response.json({ memories: rows });
  } catch {
    return Response.json({ memories: [], error: "Memory storage is unavailable." }, { status: 503 });
  }
}

export async function POST(request: NextRequest) {
  let body: { content?: unknown; category?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return Response.json({ error: "The request body must be valid JSON." }, { status: 400 });
  }
  const content = typeof body.content === "string" ? body.content.trim().slice(0, 5000) : "";
  if (!content) return Response.json({ error: "Memory cannot be empty." }, { status: 400 });
  const category = typeof body.category === "string" && categories.has(body.category) ? body.category : "note";
  try {
    const [saved] = await db.insert(memories).values({ content, category, source: "user" }).returning();
    await writeActivity("Memory saved", `Saved a ${category} memory.`);
    return Response.json({ memory: saved }, { status: 201 });
  } catch {
    return Response.json({ error: "Memory could not be saved." }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  const id = request.nextUrl.searchParams.get("id");
  const clear = request.nextUrl.searchParams.get("all") === "true";
  if (!id && !clear) return Response.json({ error: "Choose a memory to delete or explicitly request clear all." }, { status: 400 });
  try {
    if (id) await db.delete(memories).where((await import("drizzle-orm")).eq(memories.id, id));
    else await db.delete(memories);
    await writeActivity(id ? "Memory deleted" : "Memory cleared", id ? "One saved memory was deleted." : "All saved memories were deleted.");
    return Response.json({ ok: true });
  } catch {
    return Response.json({ error: "Memory could not be deleted." }, { status: 500 });
  }
}
