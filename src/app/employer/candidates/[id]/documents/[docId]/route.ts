import { NextResponse } from "next/server";
import { getEmployerContext } from "@/server/auth/session";
import { findViewableApplication, logApplicantFileAccess } from "@/server/queries/hiring-data";
import { fileResponse } from "@/server/services/file-response";
import { readStoredFile } from "@/server/services/storage";

const notFound = () => new NextResponse("Not found", { status: 404 });

/** Access-checked download of an applicant's uploaded document. PDFs preview inline; `?download=1` forces a save. Never cached. */
export async function GET(req: Request, { params }: RouteContext<"/employer/candidates/[id]/documents/[docId]">) {
  const { id, docId } = await params;
  const ctx = await getEmployerContext();
  if (!ctx || !ctx.can("applications:view")) return notFound();
  const found = await findViewableApplication(ctx, id);
  if (!found) return notFound();
  const app = found.application;
  const doc = app.documents.find((d) => d.id === docId);
  if (!doc || !doc.storageKey.startsWith(`${app.orgId}/`)) return notFound();
  const bytes = await readStoredFile(doc.storageKey);
  if (!bytes) return new NextResponse("This document isn't available.", { status: 404 });

  await logApplicantFileAccess(ctx, app.candidateId, doc.fileName);
  const download = new URL(req.url).searchParams.get("download") === "1";
  return fileResponse(bytes, { mimeType: doc.mimeType, fileName: doc.fileName, download });
}
