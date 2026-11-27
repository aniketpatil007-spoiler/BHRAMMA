import { NextRequest } from "next/server";
import { writeActivity } from "@/lib/activity";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  let body: { query?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return Response.json({ error: "The request body must be valid JSON." }, { status: 400 });
  }
  const query = typeof body.query === "string" ? body.query.trim().slice(0, 500) : "";
  if (!query) return Response.json({ error: "Enter a search query." }, { status: 400 });
  const key = process.env.TAVILY_API_KEY?.trim();
  if (!key) return Response.json({ error: "Tavily is not configured. Add TAVILY_API_KEY to the server environment." }, { status: 503 });

  let response: Response;
  try {
    response = await fetch("https://api.tavily.com/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ api_key: key, query, search_depth: "basic", max_results: 5, include_answer: true }),
      signal: AbortSignal.timeout(25_000),
    });
  } catch {
    return Response.json({ error: "Tavily could not be reached. Please try again." }, { status: 502 });
  }
  if (response.status === 401 || response.status === 403) return Response.json({ error: "Tavily authentication failed. Check the server-side API key." }, { status: 502 });
  if (!response.ok) return Response.json({ error: `Tavily returned an error (${response.status}).` }, { status: 502 });

  try {
    const data = (await response.json()) as {
      answer?: string;
      results?: Array<{ title?: string; url?: string; content?: string; score?: number }>;
    };
    const results = (data.results ?? []).slice(0, 5).map((result) => ({
      title: (result.title || "Untitled result").slice(0, 300),
      url: result.url || "",
      content: (result.content || "").slice(0, 1200),
      score: typeof result.score === "number" ? result.score : 0,
    }));
    await writeActivity("Web search", `Searched Tavily for: ${query.slice(0, 300)}.`);
    return Response.json({ answer: data.answer || "", results });
  } catch {
    return Response.json({ error: "Tavily returned an unreadable response." }, { status: 502 });
  }
}
