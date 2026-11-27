"use client";

export type OcrResult = { text: string; confidence: number | null; words: number };

export const OCR_LANGUAGES = [
  { value: "eng", label: "English" },
  { value: "hin", label: "Hindi" },
  { value: "eng+hin", label: "English + Hindi" },
  { value: "spa", label: "Spanish" },
  { value: "fra", label: "French" },
  { value: "deu", label: "German" },
];

type OcrProgress = { status?: string; progress?: number };
type OcrWorker = {
  recognize: (image: string | HTMLCanvasElement | HTMLImageElement | Blob) => Promise<{
    data?: { text?: string; confidence?: number };
  }>;
  terminate: () => Promise<unknown>;
};
type OcrModule = {
  createWorker: (
    langs: string,
    oem: number,
    options?: { logger?: (message: OcrProgress) => void },
  ) => Promise<OcrWorker>;
};

/**
 * Runs OCR entirely inside the browser. The image is never uploaded, so private
 * screen content stays on the user's machine. Language data is downloaded once
 * by Tesseract and cached by the browser.
 */
export async function recognizeText(
  image: string | HTMLCanvasElement | HTMLImageElement | Blob,
  language = "eng",
  onProgress?: (stage: string, ratio: number) => void,
): Promise<OcrResult> {
  let worker: OcrWorker | null = null;
  try {
    const module = (await import("tesseract.js")) as unknown as OcrModule;
    if (typeof module.createWorker !== "function") {
      throw new Error("The OCR engine could not start in this browser.");
    }
    onProgress?.("Preparing OCR engine", 0.08);
    worker = await module.createWorker(language, 1, {
      logger: (message) => {
        const ratio = typeof message.progress === "number" ? message.progress : 0;
        onProgress?.(message.status || "Reading text", Math.min(0.99, 0.15 + ratio * 0.8));
      },
    });
    onProgress?.("Reading text from image", 0.2);
    const result = await worker.recognize(image);
    const text = (result.data?.text ?? "").replace(/\r\n/g, "\n").trim();
    if (!text) throw new Error("No readable text was found. Try a larger, clearer capture.");
    const confidence = typeof result.data?.confidence === "number" ? result.data.confidence : null;
    return { text, confidence, words: text.split(/\s+/).filter(Boolean).length };
  } catch (error) {
    if (error instanceof Error && /Failed to fetch|NetworkError|load/i.test(error.message)) {
      throw new Error("OCR language data could not be downloaded. Check your internet connection and try again.");
    }
    throw error instanceof Error ? error : new Error("Text extraction failed. Please try again.");
  } finally {
    await worker?.terminate().catch(() => undefined);
  }
}

export function downloadTextFile(text: string, fileName: string) {
  const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName.replace(/[^a-z0-9._-]/gi, "-").slice(-80) || "bhrama-extract.txt";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
