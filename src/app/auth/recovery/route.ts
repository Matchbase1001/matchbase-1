import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/config/env";
import { recoverySite } from "@/lib/auth/password-recovery";
import { dataMode } from "@/server/db/mode";
import { mergePendingCookies } from "@/server/supabase/pending-cookies";

interface PendingCookie {
  name: string;
  value: string;
  options?: {
    domain?: string;
    expires?: Date;
    httpOnly?: boolean;
    maxAge?: number;
    path?: string;
    sameSite?: boolean | "lax" | "strict" | "none";
    secure?: boolean;
  };
}

/**
 * Supabase Auth's password-reset email links here with a one-time code or
 * token hash. The recovery session is written onto the redirect, then the
 * person sets a new password on /reset-password/live.
 */
export async function GET(request: NextRequest) {
  if (dataMode() === "demo") return new NextResponse("Not found", { status: 404 });

  const site = recoverySite(request.nextUrl.searchParams.get("site"));
  const jar: PendingCookie[] = [];
  const resetPage = (invalid: boolean) => {
    const target = new URL(`/reset-password/live?site=${site}`, request.url);
    if (invalid) target.searchParams.set("invalid", "1");
    return applyCookies(NextResponse.redirect(target), jar);
  };

  const providerError = request.nextUrl.searchParams.get("error");
  const code = request.nextUrl.searchParams.get("code");
  const tokenHash = request.nextUrl.searchParams.get("token_hash");
  const type = request.nextUrl.searchParams.get("type");
  if (providerError || (!code && !(tokenHash && type === "recovery"))) return resetPage(true);

  const supabase = recoveryClient(request, jar);
  if (!supabase) return resetPage(true);

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) {
      console.error("[password-reset] recovery code exchange failed", error.message);
      return resetPage(true);
    }
  } else if (tokenHash) {
    const { error } = await supabase.auth.verifyOtp({ type: "recovery", token_hash: tokenHash });
    if (error) {
      console.error("[password-reset] recovery token failed", error.message);
      return resetPage(true);
    }
  }

  return resetPage(false);
}

function recoveryClient(request: NextRequest, jar: PendingCookie[]) {
  if (!env.NEXT_PUBLIC_SUPABASE_URL || !env.NEXT_PUBLIC_SUPABASE_ANON_KEY) return null;
  const secure = request.nextUrl.protocol === "https:";
  return createServerClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    cookieOptions: { path: "/", sameSite: "lax", secure, httpOnly: true },
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: async (toSet) => {
        mergePendingCookies(jar, toSet as PendingCookie[]);
        const store = await cookies();
        for (const cookie of toSet) {
          request.cookies.set(cookie.name, cookie.value);
          try {
            store.set(cookie.name, cookie.value, cookie.options);
          } catch {
            // The redirect response still receives the merged jar.
          }
        }
      },
    },
  });
}

function applyCookies(response: NextResponse, jar: PendingCookie[]) {
  for (const cookie of jar) response.cookies.set(cookie.name, cookie.value, cookie.options);
  return response;
}
