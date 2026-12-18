import { NextResponse } from "next/server";
import { getEmployerContext } from "@/server/auth/session";
import { findViewableApplication } from "@/server/queries/hiring-data";
import { readStoredFile } from "@/server/services/storage";

const notFound = () => new NextResponse("Not found", { status: 404 });

/** Cover image for an applicant this employer is allowed to review. */
export async function GET(_req: Request, { params }: RouteContext<"/employer/candidates/[id]/cover">) {
  const { id } = await params;
  const ctx = await getEmployerContext();
  if (!ctx || !ctx.can("applications:view")) return notFound();
  const found = await findViewableApplication(ctx, id);
  if (!found) return notFound();
  const { application: app, candidate } = found;
  const cover = candidate?.cover?.kind === "upload" ? candidate.cover : undefined;
  if (!candidate || !cover || !cover.storageKey.startsWith(`${candidate.id}/`)) return notFound();
  const bytes = await readStoredFile(cover.storageKey);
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
