import { NextRequest } from "next/server";
import { writeActivity } from "@/lib/activity";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  let body: { text?: unknown; speed?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return Response.json({ error: "The request body must be valid JSON." }, { status: 400 });
  }
  const text = typeof body.text === "string" ? body.text.trim().slice(0, 2500) : "";
  if (!text) return Response.json({ error: "There is no response text to speak." }, { status: 400 });
  const key = process.env.ELEVENLABS_API_KEY?.trim();
  if (!key) return Response.json({ error: "ElevenLabs is not configured." }, { status: 503 });
  const voiceId = (process.env.ELEVENLABS_VOICE_ID || "JBFqnCBsd6RMkjVDRZzb").trim().slice(0, 100);
  const speed = typeof body.speed === "number" ? Math.min(1.2, Math.max(0.75, body.speed)) : 1;

  let response: Response;
  try {
    response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_128`, {
      method: "POST",
      headers: { "xi-api-key": key, "Content-Type": "application/json" },
      body: JSON.stringify({
        text,
        model_id: "eleven_multilingual_v2",
        voice_settings: { stability: 0.48, similarity_boost: 0.75, speed },
      }),
      signal: AbortSignal.timeout(45_000),
    });
  } catch {
    return Response.json({ error: "ElevenLabs could not be reached. Try browser voice instead." }, { status: 502 });
  }
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) return Response.json({ error: "ElevenLabs authentication failed. Check the server-side API key." }, { status: 502 });
    return Response.json({ error: `ElevenLabs returned an error (${response.status}).` }, { status: 502 });
  }
  const audio = await response.arrayBuffer();
  await writeActivity("Voice output", "Generated response speech with ElevenLabs.");
  return new Response(audio, { headers: { "Content-Type": "audio/mpeg", "Cache-Control": "no-store" } });
}
