import { authUserFromRequest, createHandoffCode } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The extension calls this (with its own valid session token) to mint a short
 * one-time code. The website exchanges that code for its own session, giving
 * the two surfaces a secure login handoff without sharing tokens.
 */
export async function POST(request: Request) {
  const user = await authUserFromRequest(request);
  if (!user) return Response.json({ error: "Sign in to the extension first." }, { status: 401 });
  const code = await createHandoffCode(user.id);
  return Response.json({ code, expiresInMs: 90_000 });
}
