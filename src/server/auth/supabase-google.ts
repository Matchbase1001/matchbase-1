import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { mergePendingCookies } from "@/server/supabase/pending-cookies";
import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/config/env";
import type { User } from "@/lib/domain/types";
import { serviceClient } from "@/server/supabase/clients";
import { SUPABASE_OAUTH_COOKIE, OAUTH_SIGNUP_COOKIE, PREVIEW_DEMO_COOKIE, SESSION_COOKIE } from "./cookie-name";
import { safeNextPath, seal, unseal, type OAuthProvider } from "./oidc";
import type { PendingOAuthSignup } from "./oauth-accounts";
import { portalHome } from "./portal-admin";
import { encodeSession, getSessionUser } from "./session";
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
  loginRedirect,
  oauthPaths,
  readOAuthRequest,
  returnPath,
  sameOriginCallback,
  type OAuthAccountSite,
  type SupabaseOAuthRequest,
} from "./supabase-oauth";

const CONTEXT_SECONDS = 10 * 60;
const PENDING_SIGNUP_SECONDS = 30 * 60;
const SESSION_SECONDS = 60 * 60 * 24 * 7;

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

function supabaseEnv(): { url: string; anonKey: string } | null {
  if (!env.NEXT_PUBLIC_SUPABASE_URL || !env.NEXT_PUBLIC_SUPABASE_ANON_KEY) return null;
  return { url: env.NEXT_PUBLIC_SUPABASE_URL, anonKey: env.NEXT_PUBLIC_SUPABASE_ANON_KEY };
}

function clientFor(request: NextRequest, jar: PendingCookie[]) {
  const creds = supabaseEnv();
  if (!creds) return null;
  const secure = request.nextUrl.protocol === "https:";
  return createServerClient(creds.url, creds.anonKey, {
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

function contextCookie(value: string): PendingCookie {
  return {
    name: SUPABASE_OAUTH_COOKIE,
    value,
    options: { httpOnly: true, sameSite: "lax", secure: env.NODE_ENV === "production", path: "/auth", maxAge: CONTEXT_SECONDS },
  };
}

function clearContextCookie(): PendingCookie {
  return { name: SUPABASE_OAUTH_COOKIE, value: "", options: { httpOnly: true, sameSite: "lax", secure: env.NODE_ENV === "production", path: "/auth", maxAge: 0 } };
}

function fail(request: NextRequest, jar: PendingCookie[], site: OAuthAccountSite, code: string, next?: string) {
  jar.push(clearContextCookie());
  return applyCookies(NextResponse.redirect(loginRedirect(request.url, site, code, next), 303), jar);
}

/**
 * Starts Google sign-in through the existing Supabase server client.
 * Demo mode never reaches this function.
 */
export async function startSupabaseGoogle(request: NextRequest): Promise<NextResponse> {
  const next = request.nextUrl.searchParams.get("next") ?? undefined;
  const site = accountSite(request.nextUrl.searchParams.get("site"));
  const intent = request.nextUrl.searchParams.get("intent") === "reauth" ? "reauth" : "signin";
  const callback = sameOriginCallback(request.nextUrl.origin);
  const creds = supabaseEnv();
  if (!callback || !creds) return NextResponse.redirect(loginRedirect(request.url, site, "not_configured", next), 303);

  let uid: string | undefined;
  if (intent === "reauth") {
    const session = await getSessionUser();
    if (!session) return NextResponse.redirect(loginRedirect(request.url, site, "state", next), 303);
    uid = session.user.id;
  }

  const context: SupabaseOAuthRequest = {
    provider: "google",
    site,
    next: safeNextPath(next),
    intent,
    uid,
  };

  const jar: PendingCookie[] = [];
  const supabase = clientFor(request, jar);
  if (!supabase) return NextResponse.redirect(loginRedirect(request.url, site, "not_configured", next), 303);
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: callback,
      skipBrowserRedirect: true,
      queryParams: { prompt: intent === "reauth" ? "login" : "select_account" },
    },
  });
  if (error || !data.url) return fail(request, jar, site, classifySupabaseAuthError(error?.message ?? null), context.next);
  jar.push(contextCookie(seal(context, CONTEXT_SECONDS)));
  return applyCookies(NextResponse.redirect(authorizeUrlWithApiKey(data.url, creds.anonKey), 303), jar);
}

type ProfileRow = { id: string; email: string; name: string; platform_role: string | null; created_at: string; is_demo: boolean; must_change_password: boolean | null };

async function loadProfile(userId: string): Promise<ProfileRow | null> {
  const service = serviceClient();
  const full = await service.from("profiles").select("id, email, name, platform_role, created_at, is_demo, must_change_password").eq("id", userId).maybeSingle();
  if (!full.error) return full.data as ProfileRow | null;
  if (!missingPasswordFlagColumn(full.error)) throw full.error;
  const basic = await service.from("profiles").select("id, email, name, platform_role, created_at, is_demo").eq("id", userId).maybeSingle();
  if (basic.error) throw basic.error;
  return basic.data ? { ...(basic.data as Omit<ProfileRow, "must_change_password">), must_change_password: false } : null;
}

async function firstId(table: "candidates" | "org_members" | "employees", column: "id" | "org_id", userId: string): Promise<string | undefined> {
  const { data, error } = await serviceClient().from(table).select(column).eq("user_id", userId).limit(1);
  if (error) {
    if (missingRelation(error)) return undefined;
    throw error;
  }
  const row = (data?.[0] ?? null) as Record<string, unknown> | null;
  const value = row?.[column];
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

async function ownedRows(userId: string) {
  const [profile, candidateId, orgId, employmentId] = await Promise.all([
    loadProfile(userId),
    firstId("candidates", "id", userId),
    firstId("org_members", "org_id", userId),
    firstId("employees", "id", userId),
  ]);
  return {
    profile,
    hasCandidate: Boolean(candidateId),
    candidateId,
    hasOrg: Boolean(orgId),
    orgId,
    hasEmployment: Boolean(employmentId),
  };
}

function toUser(profile: NonNullable<Awaited<ReturnType<typeof ownedRows>>["profile"]>, candidateId?: string): User {
  const role = acceptedPlatformRole(profile.email, profile.platform_role);
  return {
    id: profile.id,
    email: profile.email,
    name: profile.name,
    platformRole: role,
    mustChangePassword: Boolean(profile.must_change_password),
    candidateId,
    createdAt: profile.created_at,
    isDemo: profile.is_demo,
  };
}

async function insertOwnProfile(userId: string, email: string, name: string): Promise<"ok" | "taken"> {
  const { error } = await serviceClient().from("profiles").insert({ id: userId, email, name: name.slice(0, 120), is_demo: false });
  if (!error) return "ok";
  if (/duplicate|unique/i.test(error.message)) return "taken";
  throw error;
}

/**
 * Supabase redirects here with its own authorization code. The code is exchanged
 * on the server. Profile, role and membership rows are only read for this Auth
 * user id. A verified Google email never selects a different profile.
 */
export async function finishSupabaseGoogle(request: NextRequest): Promise<NextResponse> {
  const jar: PendingCookie[] = [];
  const stored = readOAuthRequest(unseal<SupabaseOAuthRequest>((await cookies()).get(SUPABASE_OAUTH_COOKIE)?.value));
  const site = stored?.site ?? "seeker";
  const next = stored?.next;
  const providerError = request.nextUrl.searchParams.get("error");
  const providerDescription = request.nextUrl.searchParams.get("error_description");
  if (providerError) return fail(request, jar, site, classifySupabaseAuthError(providerError, providerDescription), next);

  const code = request.nextUrl.searchParams.get("code");
  if (!code) return fail(request, jar, site, "state", next);
  const supabase = clientFor(request, jar);
  if (!supabase) return fail(request, jar, site, "not_configured", next);

  const exchanged = await supabase.auth.exchangeCodeForSession(code);
  if (exchanged.error || !exchanged.data.user) {
    console.error("google sign-in exchange failed", exchanged.error?.code ?? exchanged.error?.name ?? "no user");
    return fail(request, jar, site, classifySupabaseAuthError(exchanged.error?.message ?? null), next);
  }
  const authUser = exchanged.data.user;
  const identity = assessGoogleIdentity(authUser.identities as { provider?: string; identity_data?: Record<string, unknown> }[] | undefined);
  if (!identity.ok) {
    await supabase.auth.signOut({ scope: "global" });
    return fail(request, jar, site, identity.reason === "unverified_existing_account" ? "unverified_email" : "token", next);
  }

  let rows: Awaited<ReturnType<typeof ownedRows>>;
  try {
    rows = await ownedRows(authUser.id);
    if (!rows.profile) {
      const email = identity.email;
      if (!email || authUser.email?.trim().toLowerCase() !== email) {
        await supabase.auth.signOut({ scope: "global" });
        return fail(request, jar, site, "unverified_email", next);
      }
      const inserted = await insertOwnProfile(authUser.id, email, identity.name ?? email.split("@")[0] ?? "User");
      if (inserted === "taken") {
        await supabase.auth.signOut({ scope: "global" });
        return fail(request, jar, site, "account_exists", next);
      }
      rows = await ownedRows(authUser.id);
    }
  } catch (err) {
    const text = queryErrorText(err);
    console.error("google sign-in profile load failed", text.slice(0, 240) || "empty");
    await supabase.auth.signOut({ scope: "global" });
    return fail(request, jar, site, classifySupabaseAuthError(text), next);
  }
  if (!rows.profile || rows.profile.id !== authUser.id) {
    await supabase.auth.signOut({ scope: "global" });
    return fail(request, jar, site, "account_exists", next);
  }

  const solePortal = identity.emailVerified && isSolePortalEmail(identity.email) && isSolePortalEmail(rows.profile.email);
  if (solePortal) {
    const service = serviceClient();
    const cleared = await service.from("profiles").update({ platform_role: null }).eq("platform_role", "portal_admin").neq("id", authUser.id);
    if (cleared.error) throw cleared.error;
    const promoted = await service.from("profiles").update({ platform_role: "portal_admin", must_change_password: false }).eq("id", authUser.id);
    if (promoted.error) throw promoted.error;
    rows.profile.platform_role = "portal_admin";
    rows.profile.must_change_password = false;
  }

  const decision = decideGoogleAccess({
    authUserId: authUser.id,
    profileId: rows.profile.id,
    hasOrg: rows.hasOrg,
    hasCandidate: rows.hasCandidate,
    hasEmployment: rows.hasEmployment,
    intent: stored?.intent ?? "signin",
    expectedUserId: stored?.uid,
    solePortal,
  });
  if (decision.kind === "wrong_account") {
    await supabase.auth.signOut({ scope: "global" });
    return fail(request, jar, site, "wrong_account", next);
  }

  jar.push(clearContextCookie());
  jar.push({ name: PREVIEW_DEMO_COOKIE, value: "", options: { httpOnly: true, sameSite: "lax", secure: env.NODE_ENV === "production", path: "/", maxAge: 0 } });
  const user = toUser(rows.profile, rows.candidateId);
  if (decision.kind === "finish_signup") {
    const pending: PendingOAuthSignup = {
      provider: "google" satisfies OAuthProvider,
      subject: identity.subject || authUser.id,
      email: identity.email,
      name: identity.name ?? rows.profile.name,
    };
    jar.push({
      name: OAUTH_SIGNUP_COOKIE,
      value: seal(pending, PENDING_SIGNUP_SECONDS),
      options: { httpOnly: true, sameSite: "lax", secure: request.nextUrl.protocol === "https:", path: "/", maxAge: PENDING_SIGNUP_SECONDS },
    });
    const complete = new URL(oauthPaths(site).completeSignup, request.url);
    if (next) complete.searchParams.set("next", next);
    const now = Math.floor(Date.now() / 1000);
    jar.push(sessionCookie(authUser.id, undefined, now));
    return applyCookies(NextResponse.redirect(complete, 303), jar);
  }

  const home = homeAfterGoogle({
    platformRole: user.platformRole === "platform_admin" || user.platformRole === "portal_admin" ? user.platformRole : undefined,
    hasOrg: rows.hasOrg,
    hasCandidate: rows.hasCandidate,
    hasEmployment: rows.hasEmployment,
    portalHome: user.platformRole === "portal_admin" ? portalHome(user) : null,
  });
  const now = Math.floor(Date.now() / 1000);
  jar.push(sessionCookie(authUser.id, rows.orgId, now));
  return applyCookies(NextResponse.redirect(new URL(returnPath(next, home), request.url), 303), jar);
}

function sessionCookie(userId: string, orgId: string | undefined, now: number): PendingCookie {
  return {
    name: SESSION_COOKIE,
    value: encodeSession({ uid: userId, org: orgId, exp: now + SESSION_SECONDS, at: now }),
    options: { httpOnly: true, sameSite: "lax", secure: env.NODE_ENV === "production", path: "/", maxAge: SESSION_SECONDS },
  };
}
