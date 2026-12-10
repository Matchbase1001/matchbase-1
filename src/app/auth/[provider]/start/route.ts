import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/config/env";
import { dataMode } from "@/server/db/mode";
import { OAUTH_STATE_COOKIE } from "@/server/auth/cookie-name";
import { authorizationUrl, isOAuthProvider, newHandshake, previewHostsGoogle, providerConfigured, safeNextPath, seal, sitePaths, standInAvailable } from "@/server/auth/oidc";
import { getSessionUser } from "@/server/auth/session";
import { startSupabaseGoogle } from "@/server/auth/supabase-google";

const HANDSHAKE_SECONDS = 10 * 60;

/**
 * Sends the browser to Google or Apple (or, without keys while developing, to
 * the local stand-in). The handshake (state, nonce, PKCE verifier) is kept in a
 * signed, httpOnly cookie.
 */
export async function GET(request: NextRequest, { params }: RouteContext<"/auth/[provider]/start">) {
  const { provider } = await params;
  if (!isOAuthProvider(provider)) return new NextResponse("Not found", { status: 404 });
  if (provider === "google" && (dataMode() === "supabase" || previewHostsGoogle())) return startSupabaseGoogle(request);
  const next = safeNextPath(request.nextUrl.searchParams.get("next"));
  const intent = request.nextUrl.searchParams.get("intent") === "reauth" ? "reauth" : "signin";
  // Confirming it's you only happens in the employer app.
  const site = intent === "reauth" || request.nextUrl.searchParams.get("site") === "employer" ? "employer" : undefined;
  const live = providerConfigured(provider);

  if (!live && !standInAvailable(provider)) {
    const back = new URL(sitePaths(site).login, request.url);
    back.searchParams.set("oauth_error", "not_configured");
    if (next) back.searchParams.set("next", next);
    return NextResponse.redirect(back, 303);
  }

  let who: { uid: string; org?: string } | undefined;
  if (intent === "reauth") {
    const session = await getSessionUser();
    if (!session) return NextResponse.redirect(new URL(`${sitePaths(site).login}${next ? `?next=${encodeURIComponent(next)}` : ""}`, request.url), 303);
    who = { uid: session.user.id, org: session.activeOrgId };
  }

  const handshake = newHandshake(provider, next, intent, who, site);
  // Apple returns with a cross-site form POST, which only carries SameSite=None cookies. The stand-in is same-site.
  const crossSitePost = live && provider === "apple";
  (await cookies()).set(OAUTH_STATE_COOKIE, seal(handshake, HANDSHAKE_SECONDS), {
    httpOnly: true,
    sameSite: crossSitePost ? "none" : "lax",
    secure: crossSitePost || env.NODE_ENV === "production",
    path: "/auth",
    maxAge: HANDSHAKE_SECONDS,
  });
  if (!live) return NextResponse.redirect(new URL(`/auth/${provider}/stand-in?state=${encodeURIComponent(handshake.state)}`, request.url), 303);
  return NextResponse.redirect(authorizationUrl(handshake), 303);
}
