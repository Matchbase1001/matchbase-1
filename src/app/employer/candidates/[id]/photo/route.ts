import { NextResponse } from "next/server";
import { getEmployerContext } from "@/server/auth/session";
import { db } from "@/server/demo/store";
import { readDocument } from "@/server/services/storage";

const notFound = () => new NextResponse("Not found", { status: 404 });

/** Profile photo for an applicant this employer is allowed to review. Not used for matching. */
export async function GET(_req: Request, { params }: RouteContext<"/employer/candidates/[id]/photo">) {
  const { id } = await params;
  const ctx = await getEmployerContext();
  if (!ctx || !ctx.can("applications:view")) return notFound();
  const state = db();
  const app = state.applications.find((a) => a.id === id && a.orgId === ctx.org.id);
  if (!app || (ctx.member.role === "hiring_manager" && !ctx.member.assignedJobIds.includes(app.jobId))) return notFound();
  const candidate = state.candidates.find((c) => c.id === app.candidateId);
  const photo = candidate?.photo;
  if (!photo || !photo.storageKey.startsWith(`${candidate.id}/`)) return notFound();
  const bytes = readDocument(photo.storageKey);
  if (!bytes) return notFound();
  return new NextResponse(new Uint8Array(bytes), {
    headers: {
      "content-type": photo.mimeType,
      "content-disposition": "inline",
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
