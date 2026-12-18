import { NextResponse, type NextRequest } from "next/server";
import { dataMode } from "@/server/db/mode";
import { userClient } from "@/server/supabase/clients";

/**
 * Supabase Auth's password-reset email links here with a one-time code. The
 * code becomes a short recovery session in this browser, then the person sets
 * a new password on /reset-password/live.
 */
export async function GET(request: NextRequest) {
  if (dataMode() === "demo") return new NextResponse("Not found", { status: 404 });
  const site = request.nextUrl.searchParams.get("site") === "employer" ? "employer" : "seeker";
  const code = request.nextUrl.searchParams.get("code");
  const target = new URL(`/reset-password/live?site=${site}`, request.url);
  if (!code) return NextResponse.redirect(new URL(`${target.pathname}?site=${site}&invalid=1`, request.url));
  const { error } = await (await userClient()).auth.exchangeCodeForSession(code);
  if (error) target.searchParams.set("invalid", "1");
  return NextResponse.redirect(target);
}
