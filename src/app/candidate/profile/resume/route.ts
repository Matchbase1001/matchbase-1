import { NextResponse } from "next/server";
import { requireCandidate } from "@/server/auth/session";
import { readDocument } from "@/server/services/storage";

/** The signed-in candidate's own resume. Never cached, and never served to anyone else. */
export async function GET() {
  const { candidate } = await requireCandidate();
  const doc = candidate.resume;
  if (!doc || !doc.storageKey.startsWith(`${candidate.id}/`)) return new NextResponse("Not found", { status: 404 });
  const bytes = readDocument(doc.storageKey);
  if (!bytes) return new NextResponse("This resume isn't available.", { status: 404 });
  return new NextResponse(new Uint8Array(bytes), {
    headers: {
      "content-type": doc.mimeType,
      "content-disposition": `attachment; filename="${doc.fileName.replace(/[^\w.\- ]+/g, "_")}"`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
