import { NextResponse } from "next/server";
import { getEmployerContext } from "@/server/auth/session";
import { dataMode } from "@/server/db/mode";
import { db } from "@/server/demo/store";
import { isDiscoverableBy } from "@/server/queries/marketplace";
import { readDocument } from "@/server/services/storage";

const notFound = () => new NextResponse("Not found", { status: 404 });

/** Cover chosen by a discoverable candidate. Not their profile photo. */
export async function GET(_req: Request, { params }: RouteContext<"/employer/talent-pool/[id]/cover">) {
  const { id } = await params;
  const ctx = await getEmployerContext();
  if (!ctx || !ctx.can("marketplace:search")) return notFound();
  // Talent pools still run on demo data only.
  if (dataMode() !== "demo") return notFound();
  const candidate = db().candidates.find((item) => item.id === id);
  if (!candidate || !isDiscoverableBy(candidate, ctx.org.id)) return notFound();
  const cover = candidate.cover?.kind === "upload" ? candidate.cover : undefined;
  if (!cover || !cover.storageKey.startsWith(`${candidate.id}/`)) return notFound();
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
