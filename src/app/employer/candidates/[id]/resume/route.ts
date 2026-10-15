import { NextResponse } from "next/server";
import { canSeeJob, getEmployerContext } from "@/server/auth/session";
import { commit, db } from "@/server/demo/store";
import { resumeFor } from "@/server/queries/resume";
import { readDocument } from "@/server/services/storage";
import { newId } from "@/server/util/ids";

const notFound = () => new NextResponse("Not found", { status: 404 });

/** The applicant's latest resume. PDFs open in the browser; `?download=1` (or a Word file) downloads. Never cached. */
export async function GET(req: Request, { params }: RouteContext<"/employer/candidates/[id]/resume">) {
  const { id } = await params;
  const ctx = await getEmployerContext();
  if (!ctx || !ctx.can("applications:view")) return notFound();
  const state = db();
  const app = state.applications.find((a) => a.id === id && a.orgId === ctx.org.id);
  if (!app || !canSeeJob(ctx, state.jobs.find((j) => j.id === app.jobId))) return notFound();
  const candidate = state.candidates.find((c) => c.id === app.candidateId);
  const resume = candidate ? resumeFor(app, candidate) : null;
  if (!resume?.stored) return notFound();
  const bytes = readDocument(resume.doc.storageKey);
  if (!bytes) return new NextResponse("This resume isn't available in demo storage.", { status: 404 });

  state.dataAccessLogs.unshift({ id: newId("dal"), orgId: ctx.org.id, actorId: ctx.user.id, candidateId: app.candidateId, purpose: "application_review", at: new Date().toISOString() });
  commit();
  const inline = resume.doc.mimeType === "application/pdf" && new URL(req.url).searchParams.get("download") !== "1";
  return new NextResponse(new Uint8Array(bytes), {
    headers: {
      "content-type": resume.doc.mimeType,
      "content-disposition": `${inline ? "inline" : "attachment"}; filename="${resume.doc.fileName.replace(/[^\w.\- ]+/g, "_")}"`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
