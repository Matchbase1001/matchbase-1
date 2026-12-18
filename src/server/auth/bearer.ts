import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Mobile API requests run inside a bearer scope. While one is active the
 * session comes only from the `Authorization: Bearer` token (never from
 * cookies), and the live Supabase client sends that token so row level
 * security applies to the signed-in person exactly as on the web.
 *
 * - Live (Supabase) mode: the token is the Supabase access token.
 * - Demo mode: the token is a signed Matchbase session token.
 */
export interface BearerScope {
  token: string | null;
  /** Active organisation chosen in the app (X-Matchbase-Org header). */
  orgId?: string;
}

const scope = new AsyncLocalStorage<BearerScope>();

export function withBearer<T>(value: BearerScope, fn: () => Promise<T>): Promise<T> {
  return scope.run(value, fn);
}

export function currentBearer(): BearerScope | undefined {
  return scope.getStore();
}

/** Demo-mode tokens are stateless; signing out adds them here until the server restarts. */
const revokedDemoTokens = new Set<string>();

export function revokeDemoToken(token: string) {
  revokedDemoTokens.add(token);
}

export function isRevokedDemoToken(token: string) {
  return revokedDemoTokens.has(token);
}
