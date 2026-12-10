import { NextResponse } from "next/server";
import { requireCandidate } from "@/server/auth/session";
import { qualificationDocId, readStoredFile } from "@/server/services/storage";

const notFound = () => new NextResponse("Not found", { status: 404 });

/** The signed-in candidate's own qualification PDF or screenshot. Never cached. */
export async function GET(_req: Request, { params }: RouteContext<"/candidate/profile/qualifications/[docId]">) {
  const { docId } = await params;
  const { candidate } = await requireCandidate();
  const document = candidate.qualifications.find((q) => q.document && qualificationDocId(q.document.storageKey) === docId)?.document;
  if (!document || !document.storageKey.startsWith(`${candidate.id}/`)) return notFound();
  const bytes = await readStoredFile(document.storageKey);
  if (!bytes) return notFound();
  return new NextResponse(new Uint8Array(bytes), {
    headers: {
      "content-type": document.mimeType,
      "content-disposition": `inline; filename="${document.fileName.replace(/[^\w.\- ]+/g, "_")}"`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
