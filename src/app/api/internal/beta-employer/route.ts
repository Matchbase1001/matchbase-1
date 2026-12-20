import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { createBetaEmployer } from "@/server/auth/beta-employer";
import { perfLog, perfStart } from "@/server/perf-log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function sameSecret(expected: string, got: string): boolean {
  const a = Buffer.from(expected);
  const b = Buffer.from(got);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * One-time setup for the beta employer. Hidden unless BETA_EMPLOYER_PASSWORD is set
 * on the server. The password is the account password and the request secret.
 * Remove this route after the account exists.
 */
export async function POST(request: Request) {
  const started = perfStart();
  try {
  const expected = process.env.BETA_EMPLOYER_PASSWORD?.trim();
  const got = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim() ?? "";
  if (!expected || !got || !sameSecret(expected, got)) {
    return new NextResponse(null, { status: 404 });
  }
  try {
    const result = await createBetaEmployer(expected);
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Couldn't create the employer account.";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
  } finally {
    perfLog("api.internal.beta-employer", started);
  }
}
