/** Shared password-recovery URL helpers. Safe for proxy, server, and client. */

export const RESET_SITE_KEY = "mb-reset-site";

export type RecoverySite = "seeker" | "employer";

export function recoverySite(value: string | null | undefined): RecoverySite {
  return value === "employer" ? "employer" : "seeker";
}

/** Home is the Supabase Site URL fallback when a reset email does not keep /auth/recovery. */
export function isHomeRecoveryLanding(url: URL): boolean {
  if (url.pathname !== "/") return false;
  const query = url.searchParams;
  if (query.get("type") === "recovery") return true;
  if (query.has("token_hash")) return true;
  if (query.has("code") && !query.has("state")) return true;
  if (query.has("error") && (query.has("error_code") || query.has("error_description"))) return true;
  return false;
}

export function allowedResetOrigin(hostHeader: string, protoHeader: string | null): string | null {
  const host = hostHeader.split(",")[0]?.trim();
  if (!host) return null;
  let parsed: URL;
  try {
    parsed = new URL(`https://${host}`);
  } catch {
    return null;
  }
  if (parsed.username || parsed.password || parsed.pathname !== "/") return null;
  const hostname = parsed.hostname.toLowerCase();
  const local = hostname === "localhost" || hostname === "127.0.0.1";
  const matchbase = hostname === "matchbase.com.au" || hostname === "www.matchbase.com.au";
  const vercel = hostname.endsWith(".vercel.app");
  if (!local && !matchbase && !vercel) return null;
  const proto = protoHeader === "http" || protoHeader === "https" ? protoHeader : local ? "http" : "https";
  return `${proto}://${parsed.host}`;
}

export function passwordResetRedirectTo(site: RecoverySite, headerList: { get(name: string): string | null }, fallbackOrigin: string): string {
  const host = headerList.get("x-forwarded-host") ?? headerList.get("host");
  const origin = (host ? allowedResetOrigin(host, headerList.get("x-forwarded-proto")) : null) ?? fallbackOrigin.replace(/\/$/, "");
  return `${origin}/auth/recovery?site=${site}`;
}

/** Direct Matchbase recovery link. The token hash is single-use and is never logged. */
export function passwordResetEmailHref(site: RecoverySite, headerList: { get(name: string): string | null }, fallbackOrigin: string, tokenHash: string): string {
  const url = new URL(passwordResetRedirectTo(site, headerList, fallbackOrigin));
  url.searchParams.set("token_hash", tokenHash);
  url.searchParams.set("type", "recovery");
  return url.toString();
}
