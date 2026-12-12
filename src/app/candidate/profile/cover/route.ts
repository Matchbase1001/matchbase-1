import { NextResponse } from "next/server";
import { requireCandidate } from "@/server/auth/session";
import { readStoredFile } from "@/server/services/storage";

/** The signed-in candidate's own cover image. */
export async function GET() {
  const { candidate } = await requireCandidate();
  const cover = candidate.cover?.kind === "upload" ? candidate.cover : undefined;
  if (!cover || !cover.storageKey.startsWith(`${candidate.id}/`)) return new NextResponse("Not found", { status: 404 });
  const bytes = await readStoredFile(cover.storageKey);
  if (!bytes) return new NextResponse("This cover isn't available.", { status: 404 });
  return new NextResponse(new Uint8Array(bytes), {
    headers: {
      "content-type": cover.mimeType,
      "content-disposition": "inline",
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
