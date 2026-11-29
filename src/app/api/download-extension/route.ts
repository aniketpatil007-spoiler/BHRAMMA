import { NextRequest, NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: NextRequest) {
  const zipPath = path.resolve(process.cwd(), "BHRAMA_Chrome_Extension.zip");

  if (!fs.existsSync(zipPath)) {
    return NextResponse.json(
      { error: "Extension package not found. Run npm run build:extension to generate it." },
      { status: 404 },
    );
  }

  const stat = fs.statSync(zipPath);
  const fileBuffer = fs.readFileSync(zipPath);

  return new NextResponse(fileBuffer, {
    status: 200,
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": 'attachment; filename="BHRAMA_Chrome_Extension.zip"',
      "Content-Length": String(stat.size),
      "Cache-Control": "no-cache",
    },
  });
}
