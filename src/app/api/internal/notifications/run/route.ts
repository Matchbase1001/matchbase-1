import { NextResponse } from "next/server";
import {
  processDueNotificationOutboxJobs,
  verifyNotificationOutboxSecret,
} from "@/server/jobs/notification-outbox-runner";
import { perfLog, perfStart } from "@/server/perf-log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

function extractSecret(req: Request): string | null {
  const auth = req.headers.get("authorization");
  if (auth?.toLowerCase().startsWith("bearer ")) {
    return auth.slice(7).trim();
  }
  return (
    req.headers.get("x-notification-job-secret")?.trim() ??
    req.headers.get("x-cron-secret")?.trim() ??
    null
  );
}

/**
 * Cron/internal endpoint: process due durable notification outbox rows.
 * Requires Authorization: Bearer <OFFBOARDING_JOB_SECRET|CRON_SECRET>.
 */
export async function POST(req: Request) {
  const started = perfStart();
  try {
  const secret = extractSecret(req);
  if (!verifyNotificationOutboxSecret(secret)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    await req.text();
  } catch {
    /* empty body */
  }

  try {
    const result = await processDueNotificationOutboxJobs({ secret, asOf: new Date() });
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    console.error("[notification-outbox-run] Failed", err);
    return NextResponse.json({ error: "Processing failed" }, { status: 500 });
  }
  } finally {
    perfLog("api.internal.notifications.run", started);
  }
}

/**
 * Vercel Cron calls scheduled paths with GET and `Authorization: Bearer $CRON_SECRET`.
 * The same secret check applies, so an unauthenticated GET still gets 401.
 */
export async function GET(req: Request) {
  const res = await POST(req);
  // The daily cron (about 7am Melbourne) also sends "You're working today" reminders and
  // refreshes Square sales (Vercel's plan limits how many cron jobs a project has).
  if (res.status === 200) {
    try {
      const { sendMorningShiftReminders } = await import("@/server/services/shift-alerts");
      await sendMorningShiftReminders();
    } catch (err) {
      console.error("[shift-reminders] Failed", err);
    }
    try {
      const { connectedSalesOrgs } = await import("@/server/sales/store");
      const { syncSquareSales } = await import("@/server/sales/sync");
      for (const orgId of await connectedSalesOrgs()) await syncSquareSales(orgId, 3).catch((err) => console.error("[sales-sync]", orgId, err));
    } catch (err) {
      console.error("[sales-sync] Failed", err);
    }
  }
  return res;
}
