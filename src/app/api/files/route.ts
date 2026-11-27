import { PDFParse } from "pdf-parse";
import { writeActivity } from "@/lib/activity";

export const runtime = "nodejs";

const TEXT_EXTENSIONS = new Set([
  "txt", "md", "markdown", "csv", "tsv", "py", "js", "jsx", "ts", "tsx", "json", "xml", "yaml", "yml",
  "html", "css", "scss", "c", "h", "cpp", "hpp", "java", "go", "rs", "sql", "sh", "v", "sv", "vh", "svh", "log",
]);

export async function POST(request: Request) {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return Response.json({ error: "Choose a document to read." }, { status: 400 });
  }
  const file = form.get("file");
  if (!(file instanceof File)) return Response.json({ error: "Choose a document to read." }, { status: 400 });
  if (file.size > 10 * 1024 * 1024) return Response.json({ error: "Files must be smaller than 10 MB." }, { status: 413 });

  const extension = file.name.split(".").pop()?.toLowerCase() || "";
  let text = "";
  if (extension === "pdf") {
    let parser: PDFParse | undefined;
    try {
      parser = new PDFParse({ data: Buffer.from(await file.arrayBuffer()) });
      const result = await parser.getText();
      text = result.text;
    } catch {
      return Response.json({ error: "BHRAMA could not extract text from this PDF. Scanned/image-only PDFs need OCR first." }, { status: 422 });
    } finally {
      await parser?.destroy().catch(() => undefined);
    }
  } else if (TEXT_EXTENSIONS.has(extension)) {
    try {
      text = await file.text();
    } catch {
      return Response.json({ error: "This document could not be decoded as text." }, { status: 422 });
    }
  } else {
    return Response.json({ error: "Supported formats: PDF, text, Markdown, CSV, code, JSON, YAML, and logs." }, { status: 415 });
  }

  const content = text.replace(/\u0000/g, "").trim().slice(0, 32_000);
  if (!content) return Response.json({ error: "No readable text was found in this document." }, { status: 422 });
  await writeActivity("File read", `Extracted text from a user-selected ${extension.toUpperCase()} document.`);
  return Response.json({
    name: file.name.slice(0, 180),
    content,
    truncated: text.replace(/\u0000/g, "").trim().length > 32_000,
    characters: content.length,
  });
}
