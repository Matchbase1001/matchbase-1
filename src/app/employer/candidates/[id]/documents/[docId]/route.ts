import { NextResponse } from "next/server";
import { getEmployerContext } from "@/server/auth/session";
import { commit, db } from "@/server/demo/store";
import { readDocument } from "@/server/services/storage";
import { newId } from "@/server/util/ids";

const notFound = () => new NextResponse("Not found", { status: 404 });

/** Access-checked download of an applicant's uploaded document. Responses are never cached. */
export async function GET(_req: Request, { params }: RouteContext<"/employer/candidates/[id]/documents/[docId]">) {
  const { id, docId } = await params;
  const ctx = await getEmployerContext();
  if (!ctx || !ctx.can("applications:view")) return notFound();
  const state = db();
  const app = state.applications.find((a) => a.id === id && a.orgId === ctx.org.id);
  if (!app || (ctx.member.role === "hiring_manager" && !ctx.member.assignedJobIds.includes(app.jobId))) return notFound();
  const doc = app.documents.find((d) => d.id === docId);
  if (!doc || !doc.storageKey.startsWith(`${app.orgId}/`)) return notFound();
  const bytes = readDocument(doc.storageKey);
  if (!bytes) return new NextResponse("This document isn't available in demo storage.", { status: 404 });

  state.dataAccessLogs.unshift({ id: newId("dal"), orgId: ctx.org.id, actorId: ctx.user.id, candidateId: app.candidateId, purpose: "application_review", at: new Date().toISOString() });
  commit();
  return new NextResponse(new Uint8Array(bytes), {
    headers: {
      "content-type": doc.mimeType,
      "content-disposition": `attachment; filename="${doc.fileName.replace(/[^\w.\- ]+/g, "_")}"`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
