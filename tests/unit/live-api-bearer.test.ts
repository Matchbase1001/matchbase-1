/**
 * The mobile API on the live database: the Supabase client must act as the
 * person whose access token was sent, and never fall back to cookies.
 */
import { describe, expect, it, vi } from "vitest";

const created = vi.hoisted(() => [] as { headers: Record<string, string> }[]);
vi.mock("next/headers", () => ({
  cookies: async () => {
    throw new Error("cookies must not be read in a bearer request");
  },
  headers: async () => ({ get: () => null }),
}));
vi.mock("@supabase/supabase-js", async (orig) => ({
  ...(await orig<typeof import("@supabase/supabase-js")>()),
  createClient: (_url: string, _key: string, opts: { global?: { headers?: Record<string, string> } }) => {
    created.push({ headers: opts.global?.headers ?? {} });
    return {
      auth: {
        getUser: async (jwt?: string) =>
          jwt === "live-access-token" ? { data: { user: { id: "u1", last_sign_in_at: null, created_at: null } }, error: null } : { data: { user: null }, error: { message: "no" } },
      },
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }),
    };
  },
}));
vi.mock("@/config/env", async (orig) => {
  const actual = await orig<typeof import("@/config/env")>();
  return {
    ...actual,
    env: { ...actual.env, NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co", NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon", SUPABASE_SERVICE_ROLE_KEY: "svc" },
    integrations: { ...actual.integrations, supabase: true },
  };
});

import { withBearer } from "@/server/auth/bearer";
import { getSessionUser } from "@/server/auth/session";
import { runWithDataMode } from "@/server/db/mode";
import { userClient } from "@/server/supabase/clients";

describe("bearer requests on the live database", () => {
  it("send the access token to Supabase and read no cookies", async () => {
    await runWithDataMode("supabase", () => withBearer({ token: "live-access-token" }, async () => void (await userClient())));
    expect(created.at(-1)?.headers.Authorization).toBe("Bearer live-access-token");
  });

  it("have no session without a token, and none for a token Supabase rejects", async () => {
    expect(await runWithDataMode("supabase", () => withBearer({ token: null }, getSessionUser))).toBeNull();
    expect(await runWithDataMode("supabase", () => withBearer({ token: "forged-token-value" }, getSessionUser))).toBeNull();
  });
});
