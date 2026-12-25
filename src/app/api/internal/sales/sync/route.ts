import { NextResponse } from "next/server";
import { verifyNotificationOutboxSecret } from "@/server/jobs/notification-outbox-runner";
import { syncSquareSales } from "@/server/sales/sync";
import { connectedSalesOrgs } from "@/server/sales/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Nightly: re-reads the last three days of Square sales for every connected organisation (picks up late refunds). */
export async function GET(req: Request) {
  const auth = req.headers.get("authorization");
  const secret = auth?.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : (req.headers.get("x-cron-secret")?.trim() ?? null);
  if (!verifyNotificationOutboxSecret(secret)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const orgs = await connectedSalesOrgs();
  let ok = 0;
  let failed = 0;
  for (const orgId of orgs) {
    try {
      await syncSquareSales(orgId, 3);
      ok++;
    } catch {
      failed++;
    }
  }
  return NextResponse.json({ orgs: orgs.length, ok, failed });
}
