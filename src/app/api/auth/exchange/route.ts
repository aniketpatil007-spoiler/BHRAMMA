import { exchangeHandoffCode } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  let body: { code?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return Response.json({ error: "The request body must be valid JSON." }, { status: 400 });
  }
  if (typeof body.code !== "string") return Response.json({ error: "Missing sign-in code." }, { status: 400 });
  const result = await exchangeHandoffCode(body.code);
  if ("error" in result) return Response.json({ error: result.error }, { status: 410 });
  return Response.json(result);
}
