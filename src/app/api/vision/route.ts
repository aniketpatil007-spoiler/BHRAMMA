import { NextRequest } from "next/server";
import { BHRAMA_SYSTEM_PROMPT, DEFAULT_MODELS, isProviderId } from "@/lib/assistant-prompt";
import { writeActivity } from "@/lib/activity";
import { generateWithFallback, ProviderError } from "@/lib/providers";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  let body: { image?: unknown; mimeType?: unknown; prompt?: unknown; provider?: unknown; model?: unknown; fallbackEnabled?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return Response.json({ error: "The request body must be valid JSON." }, { status: 400 });
  }
  const image = typeof body.image === "string" ? body.image : "";
  const mimeType = body.mimeType === "image/png" || body.mimeType === "image/webp" ? body.mimeType : "image/jpeg";
  const prompt = typeof body.prompt === "string" ? body.prompt.trim().slice(0, 1200) : "Describe the visible screen and help me understand it.";
  if (!image || image.length > 8_000_000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(image)) {
    return Response.json({ error: "The screen image was empty or too large. Please try again." }, { status: 400 });
  }
  const provider = isProviderId(body.provider) ? body.provider : "ollama";
  const model = typeof body.model === "string" ? body.model.trim().slice(0, 120) : DEFAULT_MODELS[provider];
  try {
    const result = await generateWithFallback({
      provider,
      model,
      systemPrompt: `${BHRAMA_SYSTEM_PROMPT}\n\nThe user explicitly asked you to analyze a screen image. Describe only what is visible, be cautious about sensitive content, and do not infer private details beyond the image.`,
      messages: [{ role: "user", content: prompt }],
      image: { data: image, mimeType },
      fallbackEnabled: body.fallbackEnabled !== false,
    });
    await writeActivity("Screen analysis", `User-approved screen image analyzed with ${result.provider}.`);
    return Response.json({ answer: result.answer, provider: result.provider, model: result.model, fellBack: result.fellBack });
  } catch (error) {
    await writeActivity("Screen analysis", "Screen analysis could not be completed.", "blocked");
    if (error instanceof ProviderError) return Response.json({ error: error.message }, { status: error.status });
    return Response.json({ error: "Screen analysis could not be completed. Check the selected model and try again." }, { status: 503 });
  }
}
