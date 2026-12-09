import { describe, expect, it } from "vitest";
import { safeNextPath } from "@/server/auth/oidc";
import { mergePendingCookies } from "@/server/supabase/pending-cookies";
import { supabaseProjectUrl } from "@/server/supabase/project-url";
import {
  accountSite,
  authorizeUrlWithApiKey,
  assessGoogleIdentity,
  classifySupabaseAuthError,
  missingPasswordFlagColumn,
  missingRelation,
  queryErrorText,
  decideGoogleAccess,
  acceptedPlatformRole,
  homeAfterGoogle,
  isSolePortalEmail,
  readOAuthRequest,
  returnPath,
  sameOriginCallback,
} from "@/server/auth/supabase-oauth";

describe("Supabase cookie writes", () => {
  it("keeps every sign-in cookie instead of the last write", () => {
    const jar: { name: string; value: string }[] = [];
    mergePendingCookies(jar, [{ name: "sb-flow", value: "slot" }]);
    mergePendingCookies(jar, [{ name: "sb-index", value: "index" }]);
    mergePendingCookies(jar, [{ name: "sb-verifier", value: "verifier" }]);
    mergePendingCookies(jar, [{ name: "sb-verifier", value: "latest" }]);
    expect(jar).toEqual([
      { name: "sb-flow", value: "slot" },
      { name: "sb-index", value: "index" },
      { name: "sb-verifier", value: "latest" },
    ]);
  });
});

describe("Supabase project URL", () => {
  it("keeps the project origin and drops a Data API path", () => {
    expect(supabaseProjectUrl("https://example.supabase.co")).toBe("https://example.supabase.co");
    expect(supabaseProjectUrl("https://example.supabase.co/rest/v1")).toBe("https://example.supabase.co");
    expect(supabaseProjectUrl("https://example.supabase.co/rest/v1/")).toBe("https://example.supabase.co");
    expect(supabaseProjectUrl("http://127.0.0.1:54321")).toBe("http://127.0.0.1:54321");
  });
});

describe("Supabase Google OAuth policy", () => {
  it("puts the public Supabase key on the browser authorize URL", () => {
    const url = authorizeUrlWithApiKey("https://example.supabase.co/auth/v1/authorize?provider=google&redirect_to=https%3A%2F%2Fmatchbase.com.au%2Fauth%2Fcallback", "public-anon-key");
    const parsed = new URL(url);
    expect(parsed.searchParams.get("apikey")).toBe("public-anon-key");
    expect(parsed.searchParams.get("provider")).toBe("google");
    expect(parsed.pathname).toBe("/auth/v1/authorize");
    expect(authorizeUrlWithApiKey(url, "other-key")).toBe(url);
  });

  it("drops a Data API prefix so Google sign-in reaches Auth", () => {
    const url = authorizeUrlWithApiKey(
      "https://example.supabase.co/rest/v1/auth/v1/authorize?provider=google",
      "public-anon-key",
    );
    const parsed = new URL(url);
    expect(parsed.origin).toBe("https://example.supabase.co");
    expect(parsed.pathname).toBe("/auth/v1/authorize");
    expect(parsed.searchParams.get("provider")).toBe("google");
    expect(parsed.searchParams.get("apikey")).toBe("public-anon-key");
  });

  it("builds a callback only from the app origin", () => {
    expect(sameOriginCallback("https://matchbase.com.au")).toBe("https://matchbase.com.au/auth/callback");
    expect(sameOriginCallback("http://localhost:3000")).toBe("http://localhost:3000/auth/callback");
    expect(sameOriginCallback("https://evil.example/auth/callback")).toBeNull();
    expect(sameOriginCallback("javascript:alert(1)")).toBeNull();
    expect(sameOriginCallback("https://user:pass@matchbase.com.au")).toBeNull();
  });

  it("accepts an employer or seeker site and a same-site return path", () => {
    expect(accountSite("employer")).toBe("employer");
    expect(accountSite("admin")).toBe("seeker");
    expect(accountSite("https://evil.example")).toBe("seeker");
    expect(safeNextPath("/candidate/dashboard")).toBe("/candidate/dashboard");
    expect(safeNextPath("//evil.example")).toBeUndefined();
    expect(safeNextPath("https://evil.example")).toBeUndefined();
    const request = readOAuthRequest({ provider: "google", site: "employer", next: "/join/abc", intent: "signin" });
    expect(request).toEqual({ provider: "google", site: "employer", next: "/join/abc", intent: "signin", uid: undefined });
    expect(readOAuthRequest({ provider: "apple", site: "employer", intent: "signin" })).toBeNull();
    expect(readOAuthRequest({ provider: "google", site: "employer", intent: "reauth" })).toBeNull();
  });

  it("does not treat an unverified Google email as an existing password account", () => {
    expect(
      assessGoogleIdentity([
        { provider: "email", identity_data: { email: "owner@matchbase.com.au" } },
        { provider: "google", identity_data: { email: "owner@matchbase.com.au", email_verified: false, sub: "g-1" } },
      ]),
    ).toEqual({ ok: false, reason: "unverified_existing_account" });
  });

  it("keeps a verified Google identity on the Auth user Supabase returned", () => {
    expect(
      assessGoogleIdentity([
        { provider: "email", identity_data: { email: "owner@matchbase.com.au" } },
        { provider: "google", identity_data: { email: "Owner@Matchbase.com.au", email_verified: true, sub: "g-1", name: "Owner" } },
      ]),
    ).toEqual({ ok: true, subject: "g-1", email: "owner@matchbase.com.au", emailVerified: true, name: "Owner" });
  });

  it("never grants a profile whose id is not the authenticated user", () => {
    expect(
      decideGoogleAccess({
        authUserId: "user-new",
        profileId: "user-existing",
        hasOrg: true,
        hasCandidate: false,
        hasEmployment: false,
        intent: "signin",
      }),
    ).toEqual({ kind: "wrong_account" });
  });

  it("sends an existing membership or candidate home without a new signup", () => {
    expect(
      decideGoogleAccess({
        authUserId: "user-1",
        profileId: "user-1",
        hasOrg: true,
        hasCandidate: true,
        hasEmployment: false,
        intent: "signin",
      }),
    ).toEqual({ kind: "returning" });
    expect(
      decideGoogleAccess({
        authUserId: "user-1",
        profileId: "user-1",
        hasOrg: false,
        hasCandidate: false,
        hasEmployment: false,
        intent: "signin",
      }),
    ).toEqual({ kind: "finish_signup" });
    expect(isSolePortalEmail("Admin@Matchbase.com.au")).toBe(true);
    expect(isSolePortalEmail("jonahskordos@gmail.com")).toBe(false);
    expect(acceptedPlatformRole("admin@matchbase.com.au", "portal_admin")).toBe("portal_admin");
    expect(acceptedPlatformRole("jonahskordos@gmail.com", "portal_admin")).toBeUndefined();
    expect(acceptedPlatformRole("admin@matchbase.com.au", "platform_admin")).toBe("platform_admin");
    expect(
      decideGoogleAccess({
        authUserId: "portal-user",
        profileId: "portal-user",
        hasOrg: false,
        hasCandidate: true,
        hasEmployment: false,
        intent: "signin",
        solePortal: true,
      }),
    ).toEqual({ kind: "returning" });
  });

  it("rejects a reauth that comes back as a different user", () => {
    expect(
      decideGoogleAccess({
        authUserId: "other-user",
        profileId: "other-user",
        hasOrg: true,
        hasCandidate: false,
        hasEmployment: false,
        intent: "reauth",
        expectedUserId: "user-1",
      }),
    ).toEqual({ kind: "wrong_account" });
  });

  it("routes by existing records and drops external or signup return paths", () => {
    expect(homeAfterGoogle({ hasOrg: true, hasCandidate: true, hasEmployment: false, portalHome: null })).toBe("/app/hiring");
    expect(homeAfterGoogle({ hasOrg: false, hasCandidate: true, hasEmployment: true, portalHome: null })).toBe("/candidate/dashboard");
    expect(homeAfterGoogle({ hasOrg: false, hasCandidate: false, hasEmployment: true, portalHome: null })).toBe("/app/teams");
    expect(homeAfterGoogle({ platformRole: "portal_admin", hasOrg: true, hasCandidate: false, hasEmployment: false, portalHome: "/admin-portal" })).toBe("/admin-portal");
    expect(returnPath("/candidate/dashboard", "/signup")).toBe("/candidate/dashboard");
    expect(returnPath("/signup", "/candidate/dashboard")).toBe("/candidate/dashboard");
    expect(returnPath(undefined, "/app/hiring")).toBe("/app/hiring");
  });

  it("classifies provider failures without turning them into a session", () => {
    expect(classifySupabaseAuthError("access_denied")).toBe("cancelled");
    expect(classifySupabaseAuthError(null, "Database error saving new user")).toBe("account_exists");
    expect(classifySupabaseAuthError("user already registered")).toBe("account_exists");
    expect(classifySupabaseAuthError("server_error", "Multiple accounts with the same email address")).toBe("account_exists");
    expect(classifySupabaseAuthError("email_not_confirmed")).toBe("unverified_email");
    expect(classifySupabaseAuthError("server_error")).toBe("exchange");
    const column = { code: "42703", message: "column profiles.must_change_password does not exist", details: null, hint: null };
    expect(queryErrorText(column)).toContain("must_change_password");
    expect(missingPasswordFlagColumn(column)).toBe(true);
    expect(missingPasswordFlagColumn({ message: "permission denied for table profiles" })).toBe(false);
    expect(missingRelation({ code: "PGRST205", message: "Could not find the table 'public.employees' in the schema cache" })).toBe(true);
  });
});
