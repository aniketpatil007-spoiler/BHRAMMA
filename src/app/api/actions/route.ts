import { NextRequest } from "next/server";
import { writeActivity } from "@/lib/activity";

export const runtime = "nodejs";

const SAFE_HANDOFFS: Record<string, { label: string; target: string; note: string }> = {
  chrome: { label: "Browser", target: "https://www.google.com", note: "Opens a browser tab; your default browser decides which app handles it." },
  vscode: { label: "Visual Studio Code", target: "vscode://", note: "Requests an OS handoff to VS Code if its URL handler is installed." },
  calculator: { label: "Calculator", target: "ms-calculator:", note: "Requests the Windows Calculator URI handler." },
  notepad: { label: "Notepad", target: "notepad:", note: "Requests a Notepad URI handoff if the browser and OS support it." },
  explorer: { label: "File Explorer", target: "file:///C:/", note: "The browser may block local file links; no files are changed." },
};

export async function POST(request: NextRequest) {
  let body: { action?: unknown; confirmed?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return Response.json({ error: "The request body must be valid JSON." }, { status: 400 });
  }
  const action = typeof body.action === "string" ? body.action : "";
  const handoff = SAFE_HANDOFFS[action];
  if (!handoff) {
    await writeActivity("Action blocked", "A non-allowlisted computer action was rejected.", "blocked");
    return Response.json({ error: "This action is not on BHRAMA's safe handoff allowlist." }, { status: 403 });
  }
  if (body.confirmed !== true) {
    await writeActivity("Action awaiting approval", `A handoff to ${handoff.label} needs explicit approval.`, "pending");
    return Response.json({ error: "Explicit confirmation is required before an OS handoff." }, { status: 409 });
  }
  await writeActivity("OS handoff requested", `User approved a browser handoff to ${handoff.label}. The OS may block or decline it.`);
  return Response.json({ label: handoff.label, target: handoff.target, note: handoff.note });
}
