import "server-only";
import { createHash, createHmac, createPrivateKey, createPublicKey, randomBytes, sign as cryptoSign, timingSafeEqual, verify as cryptoVerify, type JsonWebKey } from "node:crypto";
import { brand } from "@/config/brand";
import { env, integrations } from "@/config/env";

/**
 * "Sign in with Google" and "Sign in with Apple" over OpenID Connect
 * (authorization code flow). Tokens are exchanged and verified on the server;
 * client secrets and keys never reach the browser.
 */

export const OAUTH_PROVIDERS = ["google", "apple"] as const;
export type OAuthProvider = (typeof OAUTH_PROVIDERS)[number];

export const PROVIDER_LABELS: Record<OAuthProvider, string> = { google: "Google", apple: "Apple" };

const ENDPOINTS: Record<OAuthProvider, { authorize: string; token: string; jwks: string; issuers: string[] }> = {
  google: {
    authorize: "https://accounts.google.com/o/oauth2/v2/auth",
    token: "https://oauth2.googleapis.com/token",
    jwks: "https://www.googleapis.com/oauth2/v3/certs",
    issuers: ["https://accounts.google.com", "accounts.google.com"],
  },
  apple: {
    authorize: "https://appleid.apple.com/auth/authorize",
    token: "https://appleid.apple.com/auth/token",
    jwks: "https://appleid.apple.com/auth/keys",
    issuers: ["https://appleid.apple.com"],
  },
};

export type OAuthErrorCode = "not_configured" | "cancelled" | "state" | "exchange" | "token" | "unverified_email" | "wrong_account";

export class OAuthError extends Error {
  constructor(
    public code: OAuthErrorCode,
    message: string = code,
  ) {
    super(message);
    this.name = "OAuthError";
  }
}

export function isOAuthProvider(value: unknown): value is OAuthProvider {
  return typeof value === "string" && (OAUTH_PROVIDERS as readonly string[]).includes(value);
}

export function providerConfigured(provider: OAuthProvider): boolean {
  return integrations[provider];
}

/**
 * Without keys, a local test stand-in takes the provider's place so the flow
 * can be tried on a developer's machine. Never in production: anyone could
 * claim any email on it.
 */
export function standInAvailable(provider: OAuthProvider): boolean {
  return !providerConfigured(provider) && env.NODE_ENV !== "production";
}

/** Buttons for the sign-in pages: the real provider when it has keys, the stand-in while developing, otherwise hidden. */
export function signInOptions(): { provider: OAuthProvider; label: string; mode: "live" | "standin" }[] {
  return OAUTH_PROVIDERS.flatMap((provider) => {
    const mode = providerConfigured(provider) ? "live" : standInAvailable(provider) ? "standin" : null;
    return mode ? [{ provider, label: PROVIDER_LABELS[provider], mode }] : [];
  });
}

/**
 * Vercel preview builds can keep the demo dataset for feature testing and
 * still offer real Google sign-in. Production never takes this path.
 */
export function previewHostsGoogle(): boolean {
  return (
    process.env.VERCEL_ENV === "preview" &&
    Boolean(env.NEXT_PUBLIC_SUPABASE_URL && env.NEXT_PUBLIC_SUPABASE_ANON_KEY && env.SUPABASE_SERVICE_ROLE_KEY)
  );
}

export function displayedSignInOptions(): { provider: OAuthProvider; label: string; mode: "live" | "standin" }[] {
  if (env.APP_DATA_MODE !== "supabase" && !previewHostsGoogle()) return signInOptions();
  const apple = signInOptions().filter((option) => option.provider === "apple");
  return [{ provider: "google", label: PROVIDER_LABELS.google, mode: "live" }, ...apple];
}

export function clientId(provider: OAuthProvider): string {
  return (provider === "google" ? env.GOOGLE_CLIENT_ID : env.APPLE_CLIENT_ID) ?? "";
}

/** Only same-site paths, so a sign-in link can't bounce people to another website. */
export function safeNextPath(next: unknown): string | undefined {
  if (typeof next !== "string") return undefined;
  if (!next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return undefined;
  if (next.includes("\\") || next.includes("://") || next.includes("\0")) return undefined;
  return next;
}

export function redirectUri(provider: OAuthProvider): string {
  return `${brand.siteUrl.replace(/\/$/, "")}/auth/${provider}/callback`;
}

// ---------------------------------------------------------------------------
// Short-lived signed values (handshake state, pending signup profile)
// ---------------------------------------------------------------------------

function mac(body: string) {
  // Domain-separated from session cookies, so one can never be replayed as the other.
  return createHmac("sha256", env.SESSION_SECRET).update(`oauth:${body}`).digest("base64url");
}

export function seal(payload: object, ttlSeconds: number, now = Date.now()): string {
  const body = Buffer.from(JSON.stringify({ ...payload, exp: Math.floor(now / 1000) + ttlSeconds })).toString("base64url");
  return `${body}.${mac(body)}`;
}

export function unseal<T>(token: string | undefined, now = Date.now()): T | null {
  if (!token) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const expected = Buffer.from(mac(body));
  const actual = Buffer.from(sig);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString()) as T & { exp: number };
    return payload.exp >= now / 1000 ? payload : null;
  } catch {
    return null;
  }
}

export function sameString(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

// ---------------------------------------------------------------------------
// Authorization request
// ---------------------------------------------------------------------------

export interface Handshake {
  provider: OAuthProvider;
  state: string;
  nonce: string;
  verifier: string;
  next?: string;
  /** "reauth" confirms the signed-in person again, e.g. before setting a passcode. */
  intent: "signin" | "reauth";
  /**
   * Reauth only: who started it. Apple returns with a cross-site POST that
   * doesn't carry the (SameSite=Lax) session cookie, so it's recorded here.
   */
  uid?: string;
  org?: string;
  /** Which site the person started on. A new person finishes signing up there, as that kind of account. */
  site?: "employer";
}

export function newHandshake(
  provider: OAuthProvider,
  next: string | undefined,
  intent: Handshake["intent"],
  who?: { uid: string; org?: string },
  site?: "employer",
): Handshake {
  const random = () => randomBytes(32).toString("base64url");
  return { provider, state: random(), nonce: random(), verifier: random(), next, intent, uid: who?.uid, org: who?.org, site };
}

/** Where each site signs people in and finishes Google/Apple signups. */
export function sitePaths(site: Handshake["site"]) {
  return site === "employer" ? { login: "/employers/login", completeSignup: "/employers/signup/complete" } : { login: "/login", completeSignup: "/signup/complete" };
}

export function authorizationUrl(h: Handshake): string {
  const url = new URL(ENDPOINTS[h.provider].authorize);
  const params: Record<string, string> = {
    client_id: clientId(h.provider),
    redirect_uri: redirectUri(h.provider),
    response_type: "code",
    state: h.state,
    nonce: h.nonce,
  };
  if (h.provider === "google") {
    Object.assign(params, {
      scope: "openid email profile",
      code_challenge: createHash("sha256").update(h.verifier).digest("base64url"),
      code_challenge_method: "S256",
      prompt: h.intent === "reauth" ? "login" : "select_account",
    });
  } else {
    // Apple posts the result back as a form when name or email is requested.
    Object.assign(params, { scope: "name email", response_mode: "form_post" });
  }
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return url.toString();
}

// ---------------------------------------------------------------------------
// Token exchange
// ---------------------------------------------------------------------------

function base64urlJson(value: object) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

/** Apple's client secret is a short-lived ES256 JWT signed with the team's private key. */
export function appleClientSecret(now = Date.now()): string {
  const iat = Math.floor(now / 1000);
  const header = base64urlJson({ alg: "ES256", kid: env.APPLE_KEY_ID });
  const claims = base64urlJson({ iss: env.APPLE_TEAM_ID, iat, exp: iat + 300, aud: "https://appleid.apple.com", sub: env.APPLE_CLIENT_ID });
  const key = createPrivateKey((env.APPLE_PRIVATE_KEY ?? "").replace(/\\n/g, "\n"));
  const signature = cryptoSign("sha256", Buffer.from(`${header}.${claims}`), { key, dsaEncoding: "ieee-p1363" }).toString("base64url");
  return `${header}.${claims}.${signature}`;
}

/** Exchanges the authorization code for an ID token. */
export async function exchangeCode(h: Handshake, code: string, fetchImpl: typeof fetch = fetch): Promise<string> {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri(h.provider),
    client_id: clientId(h.provider),
    client_secret: h.provider === "google" ? (env.GOOGLE_CLIENT_SECRET ?? "") : appleClientSecret(),
  });
  if (h.provider === "google") body.set("code_verifier", h.verifier);
  let res: Response;
  try {
    res = await fetchImpl(ENDPOINTS[h.provider].token, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body,
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });
  } catch {
    throw new OAuthError("exchange", "Couldn't reach the sign-in provider.");
  }
  const json = (await res.json().catch(() => ({}))) as { id_token?: unknown };
  if (!res.ok || typeof json.id_token !== "string") throw new OAuthError("exchange", "The sign-in provider didn't return an ID token.");
  return json.id_token;
}

// ---------------------------------------------------------------------------
// ID token verification
// ---------------------------------------------------------------------------

export interface VerifiedProfile {
  provider: OAuthProvider;
  /** The provider's stable account id. Emails can change; this can't. */
  subject: string;
  email?: string;
  emailVerified: boolean;
  name?: string;
}

const jwksCache = new Map<OAuthProvider, { keys: JsonWebKey[]; at: number }>();

export async function fetchJwks(provider: OAuthProvider, fetchImpl: typeof fetch = fetch, refresh = false): Promise<JsonWebKey[]> {
  const cached = jwksCache.get(provider);
  if (cached && !refresh && Date.now() - cached.at < 60 * 60_000) return cached.keys;
  try {
    const res = await fetchImpl(ENDPOINTS[provider].jwks, { signal: AbortSignal.timeout(10_000), cache: "no-store" });
    const json = (await res.json()) as { keys?: JsonWebKey[] };
    if (!res.ok || !Array.isArray(json.keys)) throw new Error("bad jwks");
    jwksCache.set(provider, { keys: json.keys, at: Date.now() });
    return json.keys;
  } catch {
    throw new OAuthError("token", "Couldn't load the sign-in provider's keys.");
  }
}

function decodePart<T>(part: string | undefined): T {
  try {
    return JSON.parse(Buffer.from(part ?? "", "base64url").toString()) as T;
  } catch {
    throw new OAuthError("token", "Malformed ID token.");
  }
}

/** Checks the signature (RS256), issuer, audience, expiry and nonce, then returns the profile. */
export function verifyIdToken(
  provider: OAuthProvider,
  token: string,
  opts: { keys: JsonWebKey[]; audience: string; nonce: string; now?: number },
): VerifiedProfile {
  const [h, p, s] = token.split(".");
  const header = decodePart<{ alg?: string; kid?: string }>(h);
  if (header.alg !== "RS256") throw new OAuthError("token", "Unexpected token algorithm.");
  const jwk = opts.keys.find((k) => (k as { kid?: string }).kid === header.kid);
  if (!jwk) throw new OAuthError("token", "Unknown signing key.");
  const valid = cryptoVerify("RSA-SHA256", Buffer.from(`${h}.${p}`), createPublicKey({ key: jwk, format: "jwk" }), Buffer.from(s ?? "", "base64url"));
  if (!valid) throw new OAuthError("token", "Bad token signature.");

  const claims = decodePart<{ iss?: string; aud?: string | string[]; exp?: number; iat?: number; nonce?: string; sub?: string; email?: string; email_verified?: boolean | string; name?: string }>(p);
  const now = (opts.now ?? Date.now()) / 1000;
  if (!claims.iss || !ENDPOINTS[provider].issuers.includes(claims.iss)) throw new OAuthError("token", "Wrong token issuer.");
  const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!opts.audience || !audiences.includes(opts.audience)) throw new OAuthError("token", "Token wasn't issued for this app.");
  if (typeof claims.exp !== "number" || claims.exp < now - 60) throw new OAuthError("token", "Token has expired.");
  if (!claims.nonce || !sameString(claims.nonce, opts.nonce)) throw new OAuthError("token", "Token nonce doesn't match.");
  if (!claims.sub) throw new OAuthError("token", "Token has no subject.");

  return {
    provider,
    subject: claims.sub,
    email: claims.email?.trim().toLowerCase() || undefined,
    emailVerified: claims.email_verified === true || claims.email_verified === "true",
    name: claims.name?.trim() || undefined,
  };
}

/** Apple sends the person's name once, on first sign-in, as a JSON form field. It's display data only. */
export function appleNameFromForm(raw: string | null): string | undefined {
  if (!raw) return undefined;
  try {
    const user = JSON.parse(raw) as { name?: { firstName?: string; lastName?: string } };
    const name = [user.name?.firstName, user.name?.lastName].filter(Boolean).join(" ").trim();
    return name ? name.slice(0, 80) : undefined;
  } catch {
    return undefined;
  }
}
