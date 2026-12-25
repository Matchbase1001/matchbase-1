import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { brand } from "@/config/brand";
import { env, integrations } from "@/config/env";
import { loadTokens, saveTokens, type OAuthTokens } from "@/server/payroll-export/store";

/**
 * Square, read-only: business name, locations and payments. The person signs
 * in at Square and approves; Matchbase never sees their Square password.
 * Access tokens last 30 days and are refreshed with the refresh token.
 */

const SQUARE_VERSION = "2025-01-23";
const base = () => (env.SQUARE_ENVIRONMENT === "sandbox" ? "https://connect.squareupsandbox.com" : "https://connect.squareup.com");
export const SQUARE_SCOPES = ["MERCHANT_PROFILE_READ", "PAYMENTS_READ"];
export const squareConfigured = () => integrations.square;
export const squareRedirectUri = () => `${brand.siteUrl.replace(/\/$/, "")}/api/integrations/square/callback`;

export class SquareError extends Error {
  constructor(
    message: string,
    readonly status = 500,
    /** True when connecting again is the fix. */
    readonly reconnect = false,
  ) {
    super(message);
    this.name = "SquareError";
  }
}

const sign = (body: string) => createHmac("sha256", env.SESSION_SECRET).update(`square-connect:${body}`).digest("base64url");

export function connectState(orgId: string, userId: string): string {
  const body = Buffer.from(JSON.stringify({ o: orgId, u: userId, n: randomBytes(8).toString("hex"), e: Date.now() + 15 * 60_000 })).toString("base64url");
  return `${body}.${sign(body)}`;
}

export function readConnectState(state: string): { orgId: string; userId: string } | null {
  const [body, mac] = state.split(".");
  if (!body || !mac) return null;
  const expected = Buffer.from(sign(body));
  const given = Buffer.from(mac);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as { o: string; u: string; e: number };
  return parsed.e > Date.now() ? { orgId: parsed.o, userId: parsed.u } : null;
}

export function authorizeUrl(state: string): string {
  const u = new URL(`${base()}/oauth2/authorize`);
  u.searchParams.set("client_id", env.SQUARE_APP_ID ?? "");
  u.searchParams.set("scope", SQUARE_SCOPES.join(" "));
  u.searchParams.set("state", state);
  u.searchParams.set("redirect_uri", squareRedirectUri());
  if (env.SQUARE_ENVIRONMENT !== "sandbox") u.searchParams.set("session", "false");
  return u.toString();
}

interface TokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_at?: string;
  merchant_id?: string;
  errors?: { detail?: string; code?: string }[];
}

async function tokenRequest(body: Record<string, string>): Promise<OAuthTokens & { merchantId?: string }> {
  const res = await fetch(`${base()}/oauth2/token`, {
    method: "POST",
    headers: { "content-type": "application/json", "square-version": SQUARE_VERSION },
    body: JSON.stringify({ client_id: env.SQUARE_APP_ID, client_secret: env.SQUARE_APP_SECRET, ...body }),
    cache: "no-store",
  });
  const json = (await res.json().catch(() => ({}))) as TokenResponse;
  if (!res.ok || !json.access_token) throw new SquareError(json.errors?.[0]?.detail ?? `Square refused the sign-in (${res.status}).`, res.status, true);
  return {
    accessToken: json.access_token,
    refreshToken: json.refresh_token ?? body.refresh_token ?? "",
    expiresAt: json.expires_at ?? new Date(Date.now() + 29 * 86400_000).toISOString(),
    merchantId: json.merchant_id,
  };
}

export const exchangeCode = (code: string) => tokenRequest({ grant_type: "authorization_code", code, redirect_uri: squareRedirectUri() });

/** Best effort: tells Square to cancel Matchbase's access. */
export async function revokeSquare(merchantId: string | undefined): Promise<void> {
  if (!squareConfigured() || !merchantId) return;
  await fetch(`${base()}/oauth2/revoke`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Client ${env.SQUARE_APP_SECRET}`, "square-version": SQUARE_VERSION },
    body: JSON.stringify({ client_id: env.SQUARE_APP_ID, merchant_id: merchantId }),
    cache: "no-store",
  }).catch(() => undefined);
}

export interface SquareLocation {
  id: string;
  name: string;
  timezone: string;
  status: string;
  address?: string;
}

export interface SquarePaymentLite {
  createdAt: string;
  cents: number;
  locationId: string;
}

export class SquareSession {
  private constructor(
    private readonly orgId: string,
    private tokens: OAuthTokens,
  ) {}

  static async open(orgId: string): Promise<SquareSession> {
    if (!squareConfigured()) throw new SquareError("Square isn't set up on this site yet: SQUARE_APP_ID and SQUARE_APP_SECRET are missing.", 500);
    const tokens = await loadTokens(orgId, "square");
    if (!tokens) throw new SquareError("Connect Square first.", 401, true);
    return new SquareSession(orgId, tokens);
  }

  static fromTokens(orgId: string, tokens: OAuthTokens) {
    return new SquareSession(orgId, tokens);
  }

  private async accessToken(): Promise<string> {
    // Refresh a week before the 30-day token runs out.
    if (new Date(this.tokens.expiresAt).getTime() - Date.now() > 7 * 86400_000 || !this.tokens.refreshToken) return this.tokens.accessToken;
    const next = await tokenRequest({ grant_type: "refresh_token", refresh_token: this.tokens.refreshToken });
    this.tokens = { accessToken: next.accessToken, refreshToken: next.refreshToken, expiresAt: next.expiresAt };
    await saveTokens(this.orgId, "square", this.tokens);
    return this.tokens.accessToken;
  }

  async get<T>(path: string): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(`${base()}${path}`, {
        headers: { authorization: `Bearer ${await this.accessToken()}`, "square-version": SQUARE_VERSION, accept: "application/json" },
        cache: "no-store",
      });
      if (res.status === 429 && attempt < 3) {
        await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
        continue;
      }
      const json = (await res.json().catch(() => ({}))) as { errors?: { detail?: string }[] };
      if (res.status === 401) throw new SquareError("Square refused the connection. Connect Square again.", 401, true);
      if (res.status === 403) throw new SquareError("This Square account didn't allow reading sales. Connect again as the account owner.", 403, true);
      if (!res.ok) throw new SquareError(json.errors?.[0]?.detail ?? `Square returned an error (${res.status}).`, res.status);
      return json as T;
    }
  }

  async merchantName(merchantId?: string): Promise<string> {
    const r = await this.get<{ merchant?: { business_name?: string }[] | { business_name?: string } }>(`/v2/merchants/${merchantId ? encodeURIComponent(merchantId) : "me"}`);
    const m = Array.isArray(r.merchant) ? r.merchant[0] : r.merchant;
    return m?.business_name ?? "Square";
  }

  async locations(): Promise<SquareLocation[]> {
    const r = await this.get<{ locations?: { id: string; name?: string; timezone?: string; status?: string; address?: { address_line_1?: string; locality?: string } }[] }>("/v2/locations");
    return (r.locations ?? []).map((l) => ({
      id: l.id,
      name: l.name ?? l.id,
      timezone: l.timezone ?? "Australia/Melbourne",
      status: l.status ?? "ACTIVE",
      address: [l.address?.address_line_1, l.address?.locality].filter(Boolean).join(", ") || undefined,
    }));
  }

  /** Completed payments in a time range at one location, net of refunds (amount before tips). */
  async payments(locationId: string, beginIso: string, endIso: string): Promise<SquarePaymentLite[]> {
    const out: SquarePaymentLite[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 400; page++) {
      const q = new URLSearchParams({ begin_time: beginIso, end_time: endIso, location_id: locationId, limit: "100", sort_order: "ASC" });
      if (cursor) q.set("cursor", cursor);
      const r = await this.get<{
        payments?: { created_at: string; status?: string; location_id?: string; amount_money?: { amount?: number }; refunded_money?: { amount?: number } }[];
        cursor?: string;
      }>(`/v2/payments?${q}`);
      for (const p of r.payments ?? []) {
        if (p.status !== "COMPLETED") continue;
        const cents = (p.amount_money?.amount ?? 0) - (p.refunded_money?.amount ?? 0);
        out.push({ createdAt: p.created_at, cents, locationId: p.location_id ?? locationId });
      }
      cursor = r.cursor;
      if (!cursor) break;
    }
    return out;
  }
}
