import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/server/auth/cookie-name";
import { applyRefreshedCookies, refreshSupabaseSession } from "@/server/supabase/proxy-session";

/**
 * Refreshes a Supabase session on navigation, then keeps signed-out visitors
 * out of app areas. Real authorisation still happens in server code.
 * Demo mode does not call Supabase.
 */
const PROTECTED = /^\/(employer|candidate|admin|admin-portal)(\/|$)/;

export async function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  // The Google return carries a one-time code. Refreshing the session here can
  // clear the sign-in cookie before that code is exchanged.
  const refreshed = path === "/auth" || path.startsWith("/auth/") ? [] : await refreshSupabaseSession(request);
  if (PROTECTED.test(path) && !request.cookies.has(SESSION_COOKIE)) {
    const mainLogin = path.startsWith("/candidate") || path.startsWith("/admin-portal");
    const url = new URL(mainLogin ? "/login" : "/employers/login", request.url);
    url.searchParams.set("next", path + request.nextUrl.search);
    return applyRefreshedCookies(NextResponse.redirect(url), refreshed);
  }
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-pathname", path);
  return applyRefreshedCookies(NextResponse.next({ request: { headers: requestHeaders } }), refreshed);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
