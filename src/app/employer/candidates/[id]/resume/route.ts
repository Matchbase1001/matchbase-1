import { NextResponse } from "next/server";
import { getEmployerContext } from "@/server/auth/session";
import { findViewableApplication, logApplicantFileAccess } from "@/server/queries/hiring-data";
import { resumeFor } from "@/server/queries/resume";
import { fileResponse } from "@/server/services/file-response";
import { readStoredFile } from "@/server/services/storage";

const notFound = () => new NextResponse("Not found", { status: 404 });

/** The applicant's latest resume. PDFs open in the browser; `?download=1` (or a Word file) downloads. Never cached. */
export async function GET(req: Request, { params }: RouteContext<"/employer/candidates/[id]/resume">) {
  const { id } = await params;
  const ctx = await getEmployerContext();
  if (!ctx || !ctx.can("applications:view")) return notFound();
  const found = await findViewableApplication(ctx, id);
  if (!found) return notFound();
  const { application: app, candidate } = found;
  const resume = candidate ? resumeFor(app, candidate) : null;
  if (!resume?.stored) return notFound();
  const bytes = await readStoredFile(resume.doc.storageKey);
  if (!bytes) return new NextResponse("This resume isn't available.", { status: 404 });

  await logApplicantFileAccess(ctx, app.candidateId, "resume");
  const download = new URL(req.url).searchParams.get("download") === "1";
  return fileResponse(bytes, { mimeType: resume.doc.mimeType, fileName: resume.doc.fileName, download });
}
