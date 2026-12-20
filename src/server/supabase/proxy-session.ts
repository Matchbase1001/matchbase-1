import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { mergePendingCookies } from "./pending-cookies";
import { supabaseProjectUrl } from "./project-url";
import { perfLog, perfStart, wrapPerfClient } from "@/server/perf-log";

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
 * Refreshes the Supabase Auth cookies on navigation when the app is in
 * supabase mode. Demo mode makes no Supabase call. The Matchbase session
 * cookie is not treated as proof of identity.
 */
export async function refreshSupabaseSession(request: NextRequest): Promise<PendingCookie[]> {
  if (process.env.APP_DATA_MODE !== "supabase" && process.env.VERCEL_ENV !== "preview") return [];
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ? supabaseProjectUrl(process.env.NEXT_PUBLIC_SUPABASE_URL) : undefined;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) return [];
  const pending: PendingCookie[] = [];
  const supabase = wrapPerfClient(
    createServerClient(url, anonKey, {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (toSet) => {
          mergePendingCookies(pending, toSet as PendingCookie[]);
          for (const cookie of toSet) request.cookies.set(cookie.name, cookie.value);
        },
      },
    }),
    "proxy",
  );
  const started = perfStart();
  try {
    await supabase.auth.getUser();
  } catch {
    return [];
  } finally {
    perfLog("proxy.refreshSupabaseSession.getUser", started);
  }
  return pending;
}

export function applyRefreshedCookies(response: NextResponse, cookies: PendingCookie[]) {
  for (const cookie of cookies) response.cookies.set(cookie.name, cookie.value, cookie.options);
  return response;
}
