import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/server/auth/cookie-name";

/**
 * Optimistic check only: redirects signed-out visitors away from app areas.
 * Real authentication and authorisation happen on the server for every page,
 * action and route handler (see src/server/auth).
 */
export function proxy(request: NextRequest) {
  if (!request.cookies.has(SESSION_COOKIE)) {
    // Job seekers sign in on the main site; employers (and platform admins) on the employer site.
    const url = new URL(request.nextUrl.pathname.startsWith("/candidate") ? "/login" : "/employers/login", request.url);
    url.searchParams.set("next", request.nextUrl.pathname + request.nextUrl.search);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/employer/:path*", "/candidate/:path*", "/admin/:path*"],
};
