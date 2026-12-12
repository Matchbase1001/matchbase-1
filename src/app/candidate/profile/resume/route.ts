import { NextResponse } from "next/server";
import { requireCandidate } from "@/server/auth/session";
import { fileResponse } from "@/server/services/file-response";
import { readStoredFile } from "@/server/services/storage";

/** The signed-in candidate's own resume. PDFs preview inline; `?download=1` saves a copy. Never cached. */
export async function GET(req: Request) {
  const { candidate } = await requireCandidate();
  const doc = candidate.resume;
  if (!doc || !doc.storageKey.startsWith(`${candidate.id}/`)) return new NextResponse("Not found", { status: 404 });
  const bytes = await readStoredFile(doc.storageKey);
  if (!bytes) return new NextResponse("This resume isn't available.", { status: 404 });
  const download = new URL(req.url).searchParams.get("download") === "1";
  return fileResponse(bytes, { mimeType: doc.mimeType, fileName: doc.fileName, download });
}
