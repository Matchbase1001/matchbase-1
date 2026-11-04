import { NextResponse } from "next/server";
import {
  processDueNotificationOutboxJobs,
  verifyNotificationOutboxSecret,
} from "@/server/jobs/notification-outbox-runner";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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
}

export async function GET() {
  return NextResponse.json({ error: "Method not allowed" }, { status: 405 });
}
