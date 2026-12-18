import { NextResponse } from "next/server";
import type { QualificationDocument } from "@/lib/domain/types";
import { getEmployerContext } from "@/server/auth/session";
import { findViewableApplication, logApplicantFileAccess } from "@/server/queries/hiring-data";
import { qualificationDocId, readStoredFile } from "@/server/services/storage";

const notFound = () => new NextResponse("Not found", { status: 404 });

/** Qualification documentation for an applicant this employer is allowed to review. */
export async function GET(_req: Request, { params }: RouteContext<"/employer/candidates/[id]/qualifications/[docId]">) {
  const { id, docId } = await params;
  const ctx = await getEmployerContext();
  if (!ctx || !ctx.can("applications:view")) return notFound();
  const found = await findViewableApplication(ctx, id);
  if (!found) return notFound();
  const { application: app, candidate } = found;
  const fromFacts = app.facts.qualifications?.value.kind === "qualifications" ? app.facts.qualifications.value.value : [];
  const documents: QualificationDocument[] = [...fromFacts, ...(candidate?.qualifications ?? [])].flatMap((q) => (q.document ? [q.document] : []));
  const document = documents.find((d) => qualificationDocId(d.storageKey) === docId && d.storageKey.startsWith(`${app.candidateId}/`));
  if (!document) return notFound();
  const bytes = await readStoredFile(document.storageKey);
  if (!bytes) return new NextResponse("This document isn't available.", { status: 404 });

  await logApplicantFileAccess(ctx, app.candidateId, document.fileName);
  return new NextResponse(new Uint8Array(bytes), {
    headers: {
      "content-type": document.mimeType,
      "content-disposition": `inline; filename="${document.fileName.replace(/[^\w.\- ]+/g, "_")}"`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
