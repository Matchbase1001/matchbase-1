import { NextResponse } from "next/server";
import { canSeeJob, getEmployerContext } from "@/server/auth/session";
import { db } from "@/server/demo/store";
import { readDocument } from "@/server/services/storage";

const notFound = () => new NextResponse("Not found", { status: 404 });

/** Cover image for an applicant this employer is allowed to review. */
export async function GET(_req: Request, { params }: RouteContext<"/employer/candidates/[id]/cover">) {
  const { id } = await params;
  const ctx = await getEmployerContext();
  if (!ctx || !ctx.can("applications:view")) return notFound();
  const state = db();
  const app = state.applications.find((a) => a.id === id && a.orgId === ctx.org.id);
  if (!app || !canSeeJob(ctx, state.jobs.find((j) => j.id === app.jobId))) return notFound();
  const candidate = state.candidates.find((c) => c.id === app.candidateId);
  const cover = candidate?.cover?.kind === "upload" ? candidate.cover : undefined;
  if (!candidate || !cover || !cover.storageKey.startsWith(`${candidate.id}/`)) return notFound();
  const bytes = readDocument(cover.storageKey);
  if (!bytes) return notFound();
  return new NextResponse(new Uint8Array(bytes), {
    headers: {
      "content-type": cover.mimeType,
      "content-disposition": "inline",
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
