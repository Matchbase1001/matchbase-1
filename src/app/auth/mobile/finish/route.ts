import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/server/auth/cookie-name";
import { unseal } from "@/server/auth/oidc";
import { MOBILE_HANDOFF_COOKIE, mobileReturn, sealHandoffCode, type HandoffStart } from "@/server/auth/mobile-handoff";
import { dataMode } from "@/server/db/mode";
import { userClient } from "@/server/supabase/clients";

/**
 * End of a website sign-in that the phone app started: turns the browser's new
 * session into a one-time code for the app, then forgets the session in this
 * browser so the app is the only place it lives.
 */
export async function GET(request: NextRequest) {
  const start = unseal<HandoffStart>(request.cookies.get(MOBILE_HANDOFF_COOKIE)?.value);
  if (!start) return clearing(request, NextResponse.redirect(mobileReturn({ error: "expired" }), 303));
  if (dataMode() !== "supabase") return clearing(request, NextResponse.redirect(mobileReturn({ error: "unavailable" }), 303));

  const sb = await userClient();
  const { data: who } = await sb.auth.getUser();
  const { data } = await sb.auth.getSession();
  const s = data.session;
  if (!who.user || !s || s.user.id !== who.user.id) return clearing(request, NextResponse.redirect(mobileReturn({ error: "cancelled" }), 303));

  const code = sealHandoffCode({ accessToken: s.access_token, refreshToken: s.refresh_token, expiresAt: new Date((s.expires_at ?? 0) * 1000).toISOString() }, start.challenge);
  return clearing(request, NextResponse.redirect(mobileReturn({ code, tab: start.tab }), 303));
}

/** Drops the handoff and this browser's sign-in cookies; the app now holds the session. */
function clearing(request: NextRequest, res: NextResponse): NextResponse {
  for (const c of request.cookies.getAll()) {
    if (c.name === MOBILE_HANDOFF_COOKIE || c.name === SESSION_COOKIE || c.name.startsWith("sb-")) res.cookies.set(c.name, "", { path: "/", maxAge: 0 });
  }
  return res;
}
