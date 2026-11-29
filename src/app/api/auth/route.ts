import { NextRequest } from "next/server";
import { writeActivity } from "@/lib/activity";
import {
  authUserFromRequest,
  createUser,
  destroySession,
  isValidEmail,
  loginUser,
  parseJwtPayload,
  syncFirebaseUser,
} from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const user = await authUserFromRequest(request);
  if (!user) return Response.json({ error: "Not signed in." }, { status: 401 });
  return Response.json({ user });
}

export async function POST(request: NextRequest) {
  let body: { action?: unknown; email?: unknown; password?: unknown; name?: unknown; idToken?: unknown; uid?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return Response.json({ error: "The request body must be valid JSON." }, { status: 400 });
  }

  const action = body.action;
  let email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";

  if (action === "firebase") {
    const idToken = typeof body.idToken === "string" ? body.idToken : "";
    let name = typeof body.name === "string" ? body.name : "";
    const uid = typeof body.uid === "string" ? body.uid : "";
    if (idToken) {
      const decoded = parseJwtPayload(idToken);
      if (decoded) {
        if (!email && decoded.email) email = String(decoded.email).trim().toLowerCase();
        if (!name && (decoded.name || decoded.display_name)) name = String(decoded.name || decoded.display_name);
      }
    }
    if (!email) return Response.json({ error: "Firebase email is required." }, { status: 400 });
    const result = await syncFirebaseUser(email, name, uid);
    await writeActivity("Firebase Auth Sync", `${result.user.name || result.user.email} signed in via Firebase.`);
    return Response.json(result);
  }

  if (action === "register") {
    const name = typeof body.name === "string" ? body.name : "";
    if (!isValidEmail(email)) return Response.json({ error: "Enter a valid email address." }, { status: 400 });
    if (password.length < 8) return Response.json({ error: "The password must be at least 8 characters." }, { status: 400 });
    const result = await createUser(name, email, password);
    if ("error" in result) return Response.json({ error: result.error }, { status: 409 });
    await writeActivity("Account created", "A new BHRAMA account was registered.");
    return Response.json(result, { status: 201 });
  }

  if (action === "login") {
    if (!email || !password) return Response.json({ error: "Enter your email and password." }, { status: 400 });
    const result = await loginUser(email, password);
    if ("error" in result) return Response.json({ error: result.error }, { status: 401 });
    await writeActivity("Signed in", `${result.user.name || result.user.email} signed in.`);
    return Response.json(result);
  }

  if (action === "logout") {
    const user = await authUserFromRequest(request);
    if (!user) return Response.json({ error: "Not signed in." }, { status: 401 });
    const token = (request.headers.get("authorization") || "").replace(/^Bearer /, "");
    await destroySession(token);
    return Response.json({ ok: true });
  }

  return Response.json({ error: "Unknown auth action." }, { status: 400 });
}
