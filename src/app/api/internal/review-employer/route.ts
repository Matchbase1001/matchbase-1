import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { createReviewEmployer } from "@/server/auth/review-employer";
import { perfLog, perfStart } from "@/server/perf-log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function sameSecret(expected: string, got: string): boolean {
  const a = Buffer.from(expected);
  const b = Buffer.from(got);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * One-time setup for the App Store review employer. Hidden unless
 * REVIEW_EMPLOYER_SETUP_SECRET and REVIEW_EMPLOYER_PASSWORD are set.
 * Remove this route after the account exists.
 */
export async function POST(request: Request) {
  const started = perfStart();
  try {
    const expected = process.env.REVIEW_EMPLOYER_SETUP_SECRET?.trim();
    const password = process.env.REVIEW_EMPLOYER_PASSWORD?.trim();
    const got = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim() ?? "";
    if (!expected || !password || !got || !sameSecret(expected, got)) {
      return new NextResponse(null, { status: 404 });
    }
    try {
      const result = await createReviewEmployer(password);
      return NextResponse.json({ ok: true, ...result });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Couldn't create the employer account.";
      return NextResponse.json({ ok: false, error: message }, { status: 500 });
    }
  } finally {
    perfLog("api.internal.review-employer", started);
  }
}
