import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/config/env";
import { MOBILE_FINISH_PATH } from "@/lib/jobs/public-link";
import { seal } from "@/server/auth/oidc";
import { HANDOFF_START_SECONDS, isValidChallenge, MOBILE_HANDOFF_COOKIE, mobileReturn, type HandoffStart } from "@/server/auth/mobile-handoff";

/**
 * The phone app opens this in a private in-app browser to sign in with Google
 * or to create an account on the website. It remembers the app's challenge,
 * then sends the browser to the website's own sign-in or sign-up, which comes
 * back to /auth/mobile/finish.
 */
export function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams;
  const challenge = q.get("challenge");
  if (!isValidChallenge(challenge)) return NextResponse.redirect(mobileReturn({ error: "invalid_request" }), 303);
  const tab: HandoffStart["tab"] = q.get("tab") === "employer" ? "employer" : "candidate";
  const flow = q.get("flow");

  let target: URL;
  if (flow === "google") {
    target = new URL("/auth/google/start", request.url);
    target.searchParams.set("next", MOBILE_FINISH_PATH);
    if (tab === "employer") target.searchParams.set("site", "employer");
  } else if (flow === "signup") {
    target = new URL("/signup", request.url);
    target.searchParams.set("next", MOBILE_FINISH_PATH);
  } else {
    return NextResponse.redirect(mobileReturn({ error: "invalid_request" }), 303);
  }

  const res = NextResponse.redirect(target, 303);
  res.cookies.set(MOBILE_HANDOFF_COOKIE, seal({ challenge, tab } satisfies HandoffStart, HANDOFF_START_SECONDS), {
    httpOnly: true,
    sameSite: "lax",
    secure: env.NODE_ENV === "production",
    path: "/",
    maxAge: HANDOFF_START_SECONDS,
  });
  return res;
}
