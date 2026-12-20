import { NextResponse } from "next/server";
import { getSessionUser } from "@/server/auth/session";
import { dataMode } from "@/server/db/mode";
import { db } from "@/server/demo/store";
import { loadLiveCandidate } from "@/server/queries/live-admin";
import { readStoredFile } from "@/server/services/storage";

const notFound = () => new NextResponse("Not found", { status: 404 });

/** Private employment evidence. Platform admins only. Never a public file URL. */
export async function GET(_req: Request, { params }: RouteContext<"/admin/employment-reviews/[candidateId]/[experienceId]">) {
  const session = await getSessionUser();
  if (session?.user.platformRole !== "platform_admin") return notFound();
  const { candidateId, experienceId } = await params;
  const candidate = dataMode() === "supabase" ? await loadLiveCandidate(candidateId) : db().candidates.find((item) => item.id === candidateId);
  const entry = candidate?.experience.find((item) => item.id === experienceId);
  const evidence = entry?.verification?.method === "evidence" ? entry.verification.evidence : undefined;
  if (!candidate || !evidence || !evidence.storageKey.startsWith(`${candidate.id}/`)) return notFound();
  const bytes = await readStoredFile(evidence.storageKey);
  if (!bytes) return notFound();
  return new NextResponse(new Uint8Array(bytes), {
    headers: {
      "content-type": evidence.mimeType,
      "content-disposition": `attachment; filename="${evidence.fileName.replace(/["\r\n]/g, "")}"`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
