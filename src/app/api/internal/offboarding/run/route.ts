import { NextResponse } from "next/server";
import {
  processDueOffboardingJobs,
  verifyOffboardingJobSecret,
} from "@/server/jobs/offboarding-runner";
import { perfLog, perfStart } from "@/server/perf-log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function extractSecret(req: Request): string | null {
  const auth = req.headers.get("authorization");
  if (auth?.toLowerCase().startsWith("bearer ")) {
    return auth.slice(7).trim();
  }
  return (
    req.headers.get("x-offboarding-job-secret")?.trim() ??
    req.headers.get("x-cron-secret")?.trim() ??
    null
  );
}

/**
 * Cron/internal endpoint: process due scheduled offboarding jobs.
 * Requires Authorization: Bearer <OFFBOARDING_JOB_SECRET|CRON_SECRET>.
 * Execution time is always server-controlled (`new Date()`). Client-supplied
 * asOf / processingDate (query, header, or JSON body) is ignored so early
 * execution cannot be forced via HTTP.
 */
export async function POST(req: Request) {
  const started = perfStart();
  try {
  const secret = extractSecret(req);
  if (!verifyOffboardingJobSecret(secret)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Drain body if present but never trust client clocks / asOf.
  try {
    await req.text();
  } catch {
    // ignore empty / already-consumed body
  }

  try {
    const result = await processDueOffboardingJobs({ secret, asOf: new Date() });
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    console.error("[offboarding-run] Failed", err);
    return NextResponse.json({ error: "Processing failed" }, { status: 500 });
  }
  } finally {
    perfLog("api.internal.offboarding.run", started);
  }
}

/**
 * Vercel Cron calls scheduled paths with GET and `Authorization: Bearer $CRON_SECRET`.
 * The same secret check applies, so an unauthenticated GET still gets 401.
 */
export async function GET(req: Request) {
  return POST(req);
}
