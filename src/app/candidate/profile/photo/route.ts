import { NextResponse } from "next/server";
import { requireCandidate } from "@/server/auth/session";
import { readStoredFile } from "@/server/services/storage";

/** The signed-in candidate's own profile photo. Never cached, and never served to anyone else. */
export async function GET() {
  const { candidate } = await requireCandidate();
  const photo = candidate.photo;
  if (!photo || !photo.storageKey.startsWith(`${candidate.id}/`)) return new NextResponse("Not found", { status: 404 });
  const bytes = await readStoredFile(photo.storageKey);
  if (!bytes) return new NextResponse("This photo isn't available.", { status: 404 });
  return new NextResponse(new Uint8Array(bytes), {
    headers: {
      "content-type": photo.mimeType,
      "content-disposition": "inline",
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
