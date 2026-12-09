import { safeNextPath, sitePaths, type Handshake } from "./oidc";

/**
 * Decisions for Google sign-in through Supabase Auth.
 * Access is granted only for the Auth user id Supabase returns.
 * An email address is never used to look up or adopt a different account.
 */

export type OAuthAccountSite = "seeker" | "employer";
export type SupabaseOAuthIntent = "signin" | "reauth";

export interface SupabaseOAuthRequest {
  provider: "google";
  site: OAuthAccountSite;
  next?: string;
  intent: SupabaseOAuthIntent;
  /** Reauth only: the Matchbase user who started the check. */
  uid?: string;
}

export interface GoogleIdentityData {
  provider?: string;
  identity_data?: Record<string, unknown>;
}

export type GoogleIdentityAssessment =
  | { ok: true; subject: string; email?: string; emailVerified: boolean; name?: string }
  | { ok: false; reason: "missing" | "unverified_existing_account" };

/** The only Google account that opens the Matchbase admin portal. */
export const SOLE_PORTAL_EMAIL = "admin@matchbase.com.au";

export function isSolePortalEmail(email: string | undefined): boolean {
  return email?.trim().toLowerCase() === SOLE_PORTAL_EMAIL;
}

/** Portal access is the role plus the one reserved address. Any other address loses the role. */
export function acceptedPlatformRole(
  email: string | undefined,
  role: string | null | undefined,
): "platform_admin" | "portal_admin" | undefined {
  if (role === "platform_admin") return "platform_admin";
  if (role === "portal_admin" && isSolePortalEmail(email)) return "portal_admin";
  return undefined;
}

export type GoogleAccessDecision = { kind: "wrong_account" } | { kind: "missing_profile" } | { kind: "returning" } | { kind: "finish_signup" };

export function accountSite(value: unknown): OAuthAccountSite {
  return value === "employer" ? "employer" : "seeker";
}

export function oauthPaths(site: OAuthAccountSite) {
  return sitePaths(site === "employer" ? "employer" : undefined);
}

/**
 * The browser follows Supabase's authorize URL directly. That request has no
 * client headers, so the public anon key has to travel on the URL.
 * A Data API base ending in /rest/v1 makes this path land on PostgREST.
 */
export function authorizeUrlWithApiKey(authorizeUrl: string, apiKey: string): string {
  const url = new URL(authorizeUrl);
  const restAuth = "/rest/v1/auth/v1/";
  if (url.pathname.startsWith(restAuth)) url.pathname = `/auth/v1/${url.pathname.slice(restAuth.length)}`;
  if (!url.searchParams.get("apikey") && apiKey) url.searchParams.set("apikey", apiKey);
  return url.toString();
}

/** The only callback this app will send to Supabase. Built from the request origin, never from a query parameter. */
export function sameOriginCallback(origin: string): string | null {
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.username || url.password) return null;
  if (url.pathname !== "/" && url.pathname !== "") return null;
  if (url.search || url.hash) return null;
  return `${url.origin}/auth/callback`;
}

export function readOAuthRequest(value: unknown): SupabaseOAuthRequest | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Partial<SupabaseOAuthRequest>;
  if (record.provider !== "google") return null;
  const intent = record.intent === "reauth" ? "reauth" : record.intent === "signin" ? "signin" : null;
  if (!intent) return null;
  const uid = typeof record.uid === "string" && record.uid.length > 0 ? record.uid : undefined;
  if (intent === "reauth" && !uid) return null;
  return { provider: "google", site: accountSite(record.site), next: safeNextPath(record.next), intent, uid };
}

function flagIsTrue(value: unknown): boolean {
  return value === true || value === "true";
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

/**
 * Google may be attached to an existing email/password user only when Google
 * has verified the address. Supabase does that linking inside Auth and returns
 * the original user id. This check refuses the session when a password identity
 * is present and Google has not verified the email.
 */
export function assessGoogleIdentity(identities: GoogleIdentityData[] | null | undefined): GoogleIdentityAssessment {
  const list = identities ?? [];
  const google = list.find((identity) => identity.provider === "google");
  if (!google) return { ok: false, reason: "missing" };
  const data = google.identity_data ?? {};
  const emailVerified = flagIsTrue(data.email_verified);
  const hasPasswordIdentity = list.some((identity) => identity.provider === "email");
  if (hasPasswordIdentity && !emailVerified) return { ok: false, reason: "unverified_existing_account" };
  const email = text(data.email)?.toLowerCase();
  const name = text(data.name) ?? text(data.full_name);
  const subject = text(data.sub) ?? "";
  return { ok: true, subject, email: emailVerified ? email : undefined, emailVerified, name };
}

export function decideGoogleAccess(input: {
  authUserId: string;
  profileId: string | null;
  hasOrg: boolean;
  hasCandidate: boolean;
  hasEmployment: boolean;
  intent: SupabaseOAuthIntent;
  expectedUserId?: string;
  /** This Auth user is the sole portal account. Skip candidate signup. */
  solePortal?: boolean;
}): GoogleAccessDecision {
  if (input.profileId && input.profileId !== input.authUserId) return { kind: "wrong_account" };
  if (input.solePortal) return { kind: "returning" };
  if (input.intent === "reauth") {
    if (!input.expectedUserId || input.expectedUserId !== input.authUserId) return { kind: "wrong_account" };
    return { kind: "returning" };
  }
  if (!input.profileId) return { kind: "missing_profile" };
  if (input.hasOrg || input.hasCandidate || input.hasEmployment) return { kind: "returning" };
  return { kind: "finish_signup" };
}

/** PostgREST often returns a plain object, not an Error. Read its text without assuming a class. */
export function queryErrorText(error: unknown): string {
  if (!error || typeof error !== "object") return typeof error === "string" ? error : "";
  const record = error as { code?: unknown; message?: unknown; details?: unknown; hint?: unknown };
  return [record.code, record.message, record.details, record.hint].filter((part) => typeof part === "string").join(" ");
}

/** A later optional column is absent. The base profile columns can still be read. */
export function missingPasswordFlagColumn(error: unknown): boolean {
  const text = queryErrorText(error).toLowerCase();
  return text.includes("must_change_password") && (text.includes("does not exist") || text.includes("schema cache") || text.includes("42703") || text.includes("pgrst204"));
}

/** The membership table itself is absent, so this person simply has no row there. */
export function missingRelation(error: unknown): boolean {
  const text = queryErrorText(error).toLowerCase();
  return text.includes("pgrst205") || text.includes("42p01") || (text.includes("relation") && text.includes("does not exist"));
}

export function classifySupabaseAuthError(error: string | null, description: string | null = null): "cancelled" | "account_exists" | "unverified_email" | "exchange" {
  const blob = `${error ?? ""} ${description ?? ""}`.toLowerCase();
  if (!blob.trim()) return "exchange";
  if (blob.includes("access_denied") || blob.includes("cancel")) return "cancelled";
  if (blob.includes("not confirmed") || blob.includes("unverified") || blob.includes("email_not_confirmed")) return "unverified_email";
  if (
    blob.includes("already registered") ||
    blob.includes("already exists") ||
    blob.includes("already been registered") ||
    blob.includes("duplicate key") ||
    blob.includes("database error saving new user") ||
    blob.includes("user already") ||
    blob.includes("identity already") ||
    blob.includes("email_exists") ||
    blob.includes("user_already_exists") ||
    blob.includes("multiple accounts") ||
    (blob.includes("email address") && blob.includes("already"))
  ) {
    return "account_exists";
  }
  return "exchange";
}

/** Same destinations as homeForAsync, using rows already loaded for this Auth user id. */
export function homeAfterGoogle(input: {
  platformRole?: "platform_admin" | "portal_admin";
  hasOrg: boolean;
  hasCandidate: boolean;
  hasEmployment: boolean;
  portalHome: string | null;
}): string {
  if (input.platformRole === "portal_admin") return input.portalHome ?? "/login";
  if (input.platformRole === "platform_admin") return "/admin";
  if (input.hasOrg) return "/app/hiring";
  if (input.hasCandidate) return "/candidate/dashboard";
  if (input.hasEmployment) return "/app/teams";
  return "/signup";
}

/** Where a finished Google sign-in lands. Signup URLs are not reused as the post-login destination. */
export function returnPath(next: string | undefined, home: string): string {
  if (!next) return home;
  if (/^\/(employers\/)?signup(\/|$|\?)/.test(next)) return home;
  return next;
}

export function loginRedirect(requestUrl: string, site: OAuthAccountSite | Handshake["site"], code: string, next?: string): URL {
  const back = new URL(oauthPaths(site === "employer" ? "employer" : "seeker").login, requestUrl);
  back.searchParams.set("oauth_error", code);
  const safe = safeNextPath(next);
  if (safe) back.searchParams.set("next", safe);
  return back;
}
