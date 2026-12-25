import "server-only";
import { createServerClient } from "@supabase/ssr";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { env, integrations } from "@/config/env";
import { currentBearer } from "@/server/auth/bearer";
import { wrapPerfClient } from "@/server/perf-log";
import { requestCache } from "@/server/request-cache";
import { normaliseTimestamps } from "./normalise-timestamps";

/**
 * Supabase client factories for the Supabase data adapter.
 *
 * - userClient(): acts as the signed-in user, so row-level security applies.
 *   Use this for every employer and candidate action.
 * - serviceClient(): bypasses RLS. Only for trusted server paths that have
 *   already authorised the request (public application intake, Autopilot,
 *   Stripe webhook, invitation acceptance). Never import from client code.
 */
/**
 * The database returns timestamps as "2026-12-27T23:00:00+00:00" (or with
 * microseconds); the app makes them with toISOString() ("…T23:00:00.000Z") and
 * compares them as text in places. One format everywhere keeps those
 * comparisons right, so data responses are normalised here, once.
 */
const normalisingFetch: typeof fetch = async (input, init) => {
  const res = await fetch(input, init);
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (!url.includes("/rest/v1/") || !(res.headers.get("content-type") ?? "").includes("json")) return res;
  const text = await res.text();
  return new Response(normaliseTimestamps(text), { status: res.status, statusText: res.statusText, headers: res.headers });
};

function requireSupabase() {
  if (!integrations.supabase || !env.NEXT_PUBLIC_SUPABASE_URL || !env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    throw new Error("Supabase isn't configured (NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY).");
  }
  return { url: env.NEXT_PUBLIC_SUPABASE_URL, anonKey: env.NEXT_PUBLIC_SUPABASE_ANON_KEY };
}

const cachedUserClient = requestCache(async (bearerToken: string | null, hasBearer: boolean): Promise<SupabaseClient> => {
  const { url, anonKey } = requireSupabase();
  if (hasBearer) {
    // Mobile API: act as the person whose access token was sent. No cookies are read or written.
    return wrapPerfClient(
      createClient(url, anonKey, {
        auth: { persistSession: false, autoRefreshToken: false },
        global: { fetch: normalisingFetch, headers: bearerToken ? { Authorization: `Bearer ${bearerToken}` } : {} },
      }),
      "user",
    );
  }
  const store = await cookies();
  return wrapPerfClient(createServerClient(url, anonKey, {
    global: { fetch: normalisingFetch },
    cookies: {
      getAll: () => store.getAll(),
      setAll: (toSet) => {
        try {
          for (const { name, value, options } of toSet) store.set(name, value, options);
        } catch {
          // Called from a Server Component, where cookies are read-only; the proxy refreshes the session instead.
        }
      },
    },
  }), "user");
});

export async function userClient(): Promise<SupabaseClient> {
  const bearer = currentBearer();
  return cachedUserClient(bearer?.token ?? null, !!bearer);
}

let service: SupabaseClient | null = null;
export function serviceClient(): SupabaseClient {
  const { url } = requireSupabase();
  if (!env.SUPABASE_SERVICE_ROLE_KEY) throw new Error("SUPABASE_SERVICE_ROLE_KEY isn't set.");
  service ??= wrapPerfClient(
    createClient(url, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: normalisingFetch } }),
    "service",
  );
  return service;
}
