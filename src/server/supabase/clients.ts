import "server-only";
import { createServerClient } from "@supabase/ssr";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { env, integrations } from "@/config/env";
import { currentBearer } from "@/server/auth/bearer";
import { wrapPerfClient } from "@/server/perf-log";
import { requestCache } from "@/server/request-cache";

/**
 * Supabase client factories for the Supabase data adapter.
 *
 * - userClient(): acts as the signed-in user, so row-level security applies.
 *   Use this for every employer and candidate action.
 * - serviceClient(): bypasses RLS. Only for trusted server paths that have
 *   already authorised the request (public application intake, Autopilot,
 *   Stripe webhook, invitation acceptance). Never import from client code.
 */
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
        global: { headers: bearerToken ? { Authorization: `Bearer ${bearerToken}` } : {} },
      }),
      "user",
    );
  }
  const store = await cookies();
  return wrapPerfClient(createServerClient(url, anonKey, {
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
    createClient(url, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } }),
    "service",
  );
  return service;
}
