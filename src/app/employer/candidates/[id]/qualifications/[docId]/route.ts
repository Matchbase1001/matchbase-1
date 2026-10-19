import { NextResponse } from "next/server";
import type { QualificationDocument } from "@/lib/domain/types";
import { canSeeJob, getEmployerContext } from "@/server/auth/session";
import { commit, db } from "@/server/demo/store";
import { qualificationDocId, readDocument } from "@/server/services/storage";
import { newId } from "@/server/util/ids";

const notFound = () => new NextResponse("Not found", { status: 404 });

/** Qualification documentation for an applicant this employer is allowed to review. */
export async function GET(_req: Request, { params }: RouteContext<"/employer/candidates/[id]/qualifications/[docId]">) {
  const { id, docId } = await params;
  const ctx = await getEmployerContext();
  if (!ctx || !ctx.can("applications:view")) return notFound();
  const state = db();
  const app = state.applications.find((a) => a.id === id && a.orgId === ctx.org.id);
  if (
    !app ||
    !canSeeJob(
      ctx,
      state.jobs.find((j) => j.id === app.jobId),
    )
  )
    return notFound();
  const candidate = state.candidates.find((c) => c.id === app.candidateId);
  const fromFacts = app.facts.qualifications?.value.kind === "qualifications" ? app.facts.qualifications.value.value : [];
  const documents: QualificationDocument[] = [...fromFacts, ...(candidate?.qualifications ?? [])].flatMap((q) => (q.document ? [q.document] : []));
  const document = documents.find((d) => qualificationDocId(d.storageKey) === docId && d.storageKey.startsWith(`${app.candidateId}/`));
  if (!document) return notFound();
  const bytes = readDocument(document.storageKey);
  if (!bytes) return new NextResponse("This document isn't available in demo storage.", { status: 404 });

  state.dataAccessLogs.unshift({
    id: newId("dal"),
    orgId: ctx.org.id,
    actorId: ctx.user.id,
    candidateId: app.candidateId,
    purpose: "application_review",
    at: new Date().toISOString(),
  });
  commit();
  return new NextResponse(new Uint8Array(bytes), {
    headers: {
      "content-type": document.mimeType,
      "content-disposition": `inline; filename="${document.fileName.replace(/[^\w.\- ]+/g, "_")}"`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
