import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/server/auth/cookie-name";

/**
 * Optimistic check only: redirects signed-out visitors away from app areas.
 * Real authentication and authorisation happen on the server for every page,
 * action and route handler (see src/server/auth).
 */
export function proxy(request: NextRequest) {
  if (!request.cookies.has(SESSION_COOKIE)) {
    // Job seekers and the Admin Portal use the main login. Employers and the
    // existing operations console use the employer login.
    const mainLogin = request.nextUrl.pathname.startsWith("/candidate") || request.nextUrl.pathname.startsWith("/admin-portal");
    const url = new URL(mainLogin ? "/login" : "/employers/login", request.url);
    url.searchParams.set("next", request.nextUrl.pathname + request.nextUrl.search);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/employer/:path*", "/candidate/:path*", "/admin/:path*", "/admin-portal/:path*"],
};
