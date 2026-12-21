import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { brand } from "@/config/brand";
import { env, integrations } from "@/config/env";
import { loadIntegrations, loadTokens, saveIntegration, saveTokens, type OAuthTokens } from "./store";

/**
 * Xero Payroll AU over the official API.
 * Docs: developer.xero.com (Payroll AU 1.0 for employees, calendars and pay
 * items; Payroll AU 2.0 for timesheets). Xero allows 60 calls a minute per
 * organisation; calls that hit the limit report how long to wait.
 */

const AUTHORIZE = "https://login.xero.com/identity/connect/authorize";
const TOKEN = "https://identity.xero.com/connect/token";
const CONNECTIONS = "https://api.xero.com/connections";
const PAYROLL_V1 = "https://api.xero.com/payroll.xro/1.0";
const PAYROLL_V2 = "https://api.xero.com/payroll.xro/2.0";

export const XERO_SCOPES = ["openid", "profile", "email", "offline_access", "payroll.employees.read", "payroll.settings.read", "payroll.timesheets"];

export const xeroConfigured = () => integrations.xero;
export const xeroRedirectUri = () => `${brand.siteUrl.replace(/\/$/, "")}/api/integrations/xero/callback`;

// Sign-in -------------------------------------------------------------------

const sign = (body: string) => createHmac("sha256", env.SESSION_SECRET).update(`xero-connect:${body}`).digest("base64url");

/** Signed state tying the Xero sign-in back to this organisation and person, valid 15 minutes. */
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
  const q = new URLSearchParams({
    response_type: "code",
    client_id: env.XERO_CLIENT_ID ?? "",
    redirect_uri: xeroRedirectUri(),
    scope: XERO_SCOPES.join(" "),
    state,
  });
  return `${AUTHORIZE}?${q}`;
}

async function tokenRequest(body: Record<string, string>): Promise<OAuthTokens> {
  const res = await fetch(TOKEN, {
    method: "POST",
    headers: {
      authorization: `Basic ${Buffer.from(`${env.XERO_CLIENT_ID}:${env.XERO_CLIENT_SECRET}`).toString("base64")}`,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams(body),
    cache: "no-store",
  });
  const json = (await res.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; expires_in?: number; error?: string };
  if (!res.ok || !json.access_token || !json.refresh_token) {
    throw new XeroError(json.error === "invalid_grant" ? "The Xero connection has expired. Connect Xero again." : `Xero sign-in failed (${json.error ?? res.status}).`, res.status, true);
  }
  return { accessToken: json.access_token, refreshToken: json.refresh_token, expiresAt: new Date(Date.now() + (json.expires_in ?? 1800) * 1000).toISOString() };
}

export const exchangeCode = (code: string) => tokenRequest({ grant_type: "authorization_code", code, redirect_uri: xeroRedirectUri() });

export async function listTenants(accessToken: string): Promise<{ tenantId: string; tenantName: string }[]> {
  const res = await fetch(CONNECTIONS, { headers: { authorization: `Bearer ${accessToken}`, accept: "application/json" }, cache: "no-store" });
  if (!res.ok) throw new XeroError(`Couldn't read the connected Xero organisations (${res.status}).`, res.status);
  const rows = (await res.json()) as { tenantId: string; tenantName: string; tenantType: string }[];
  return rows.filter((r) => r.tenantType === "ORGANISATION").map((r) => ({ tenantId: r.tenantId, tenantName: r.tenantName }));
}

// Calls -----------------------------------------------------------------------

export class XeroError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly reconnect = false,
    readonly retryAfterMs?: number,
  ) {
    super(message);
  }
}

/** A Xero session for one organisation: refreshes the access token when needed (Xero rotates refresh tokens). */
export class XeroSession {
  private constructor(
    private readonly orgId: string,
    private tokens: OAuthTokens,
    readonly tenantId: string,
    readonly tenantName: string,
  ) {}

  static async open(orgId: string): Promise<XeroSession> {
    if (!xeroConfigured()) throw new XeroError("Xero isn't set up on this site yet: XERO_CLIENT_ID and XERO_CLIENT_SECRET are missing.", 500);
    const [tokens, integrations] = await Promise.all([loadTokens(orgId, "xero"), loadIntegrations(orgId)]);
    const rec = integrations.xero;
    if (!tokens || !rec.connectedTenantId) throw new XeroError("Connect Xero first.", 401, true);
    return new XeroSession(orgId, tokens, rec.connectedTenantId, rec.connectedTenantName ?? "Xero");
  }

  private async accessToken(): Promise<string> {
    if (new Date(this.tokens.expiresAt).getTime() - Date.now() > 60_000) return this.tokens.accessToken;
    this.tokens = await tokenRequest({ grant_type: "refresh_token", refresh_token: this.tokens.refreshToken });
    await saveTokens(this.orgId, "xero", this.tokens);
    return this.tokens.accessToken;
  }

  async call<T>(method: "GET" | "POST" | "DELETE", url: string, body?: unknown, idempotencyKey?: string): Promise<T> {
    const res = await fetch(url, {
      method,
      headers: {
        authorization: `Bearer ${await this.accessToken()}`,
        "xero-tenant-id": this.tenantId,
        accept: "application/json",
        ...(body ? { "content-type": "application/json" } : {}),
        ...(idempotencyKey ? { "idempotency-key": idempotencyKey.slice(0, 128) } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
    });
    if (res.status === 429) {
      const wait = Number(res.headers.get("retry-after") ?? "60");
      throw new XeroError("Xero's rate limit was reached.", 429, false, (Number.isFinite(wait) ? wait : 60) * 1000);
    }
    const text = await res.text();
    const json = text ? (JSON.parse(text) as unknown) : {};
    if (res.status === 401) throw new XeroError("Xero refused the connection. Connect Xero again.", 401, true);
    if (res.status === 403) throw new XeroError("This Xero user can't use Payroll, or the connection is missing a permission. Connect Xero again as a Payroll admin.", 403, true);
    if (!res.ok) throw new XeroError(problemText(json) ?? `Xero returned an error (${res.status}).`, res.status);
    return json as T;
  }
}

function problemText(json: unknown): string | undefined {
  const j = json as {
    problem?: { detail?: string; invalidFields?: { name?: string; reason?: string }[] };
    Message?: string;
    Elements?: { ValidationErrors?: { Message?: string }[] }[];
    detail?: string;
  };
  const fields = j.problem?.invalidFields?.map((f) => f.reason || f.name).filter(Boolean);
  if (fields?.length) return fields.join(" ");
  return j.problem?.detail || j.Elements?.[0]?.ValidationErrors?.[0]?.Message || j.Message || j.detail;
}

/** Xero 1.0 dates: "/Date(1612137600000+0000)/" → "2021-02-01". */
export function msDate(v: unknown): string | undefined {
  const m = typeof v === "string" ? v.match(/\/Date\((-?\d+)/) : null;
  return m ? new Date(Number(m[1])).toISOString().slice(0, 10) : typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : undefined;
}

export interface XeroEmployee {
  employeeId: string;
  firstName: string;
  lastName: string;
  email?: string;
  payrollCalendarId?: string;
  ordinaryEarningsRateId?: string;
  status?: string;
}

export async function xeroEmployees(s: XeroSession): Promise<XeroEmployee[]> {
  const out: XeroEmployee[] = [];
  for (let page = 1; page < 50; page++) {
    const json = await s.call<{ Employees?: Record<string, unknown>[] }>("GET", `${PAYROLL_V1}/Employees?page=${page}`);
    const rows = json.Employees ?? [];
    for (const r of rows) {
      out.push({
        employeeId: String(r.EmployeeID),
        firstName: String(r.FirstName ?? ""),
        lastName: String(r.LastName ?? ""),
        email: r.Email ? String(r.Email) : undefined,
        payrollCalendarId: r.PayrollCalendarID ? String(r.PayrollCalendarID) : undefined,
        ordinaryEarningsRateId: r.OrdinaryEarningsRateID ? String(r.OrdinaryEarningsRateID) : undefined,
        status: r.Status ? String(r.Status) : undefined,
      });
    }
    if (rows.length < 100) break;
  }
  return out;
}

export interface XeroCalendar {
  id: string;
  name: string;
  type: string;
  /** Start of the upcoming pay period (YYYY-MM-DD). */
  startDate: string;
}

export async function xeroCalendars(s: XeroSession): Promise<XeroCalendar[]> {
  const json = await s.call<{ PayrollCalendars?: Record<string, unknown>[] }>("GET", `${PAYROLL_V1}/PayrollCalendars`);
  return (json.PayrollCalendars ?? []).map((c) => ({
    id: String(c.PayrollCalendarID),
    name: String(c.Name ?? "Pay calendar"),
    type: String(c.CalendarType ?? ""),
    startDate: msDate(c.StartDate) ?? "",
  }));
}

export interface XeroEarningsRate {
  id: string;
  name: string;
  type?: string;
}

export async function xeroEarningsRates(s: XeroSession): Promise<XeroEarningsRate[]> {
  const json = await s.call<{ PayItems?: { EarningsRates?: Record<string, unknown>[] } }>("GET", `${PAYROLL_V1}/PayItems`);
  return (json.PayItems?.EarningsRates ?? [])
    .filter((r) => r.CurrentRecord !== false)
    .map((r) => ({ id: String(r.EarningsRateID), name: String(r.Name ?? "Earnings rate"), type: r.EarningsType ? String(r.EarningsType) : undefined }));
}

export interface XeroTimesheetSummary {
  timesheetID: string;
  employeeID: string;
  startDate: string;
  endDate: string;
  status: "Draft" | "Approved" | "Completed";
}

export async function findXeroTimesheet(s: XeroSession, employeeId: string, calendarId: string, start: string): Promise<XeroTimesheetSummary | null> {
  const q = new URLSearchParams({ filter: `employeeId==${employeeId},payrollCalendarId==${calendarId}`, startDate: start });
  const json = await s.call<{ timesheets?: XeroTimesheetSummary[] }>("GET", `${PAYROLL_V2}/Timesheets?${q}`);
  return (json.timesheets ?? []).find((t) => String(t.startDate).slice(0, 10) === start) ?? null;
}

export async function createXeroTimesheet(s: XeroSession, body: unknown, idempotencyKey: string): Promise<XeroTimesheetSummary> {
  const json = await s.call<{ timesheet?: XeroTimesheetSummary }>("POST", `${PAYROLL_V2}/Timesheets`, body, idempotencyKey);
  if (!json.timesheet?.timesheetID) throw new XeroError("Xero didn't return the new timesheet.", 502);
  return json.timesheet;
}

export const deleteXeroTimesheet = (s: XeroSession, id: string) => s.call("DELETE", `${PAYROLL_V2}/Timesheets/${id}`);
export const approveXeroTimesheet = (s: XeroSession, id: string) => s.call("POST", `${PAYROLL_V2}/Timesheets/${id}/Approve`);

/** Pay period of a Xero calendar that contains `date` (weekly, fortnightly, four-weekly or monthly calendars). */
export function calendarPeriodContaining(cal: XeroCalendar, date: string): { start: string; end: string } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cal.startDate)) return null;
  const day = (d: string) => Math.round(new Date(`${d}T00:00:00Z`).getTime() / 86_400_000);
  const iso = (n: number) => new Date(n * 86_400_000).toISOString().slice(0, 10);
  const len = cal.type === "WEEKLY" ? 7 : cal.type === "FORTNIGHTLY" ? 14 : cal.type === "FOURWEEKLY" ? 28 : 0;
  if (len) {
    const k = Math.floor((day(date) - day(cal.startDate)) / len);
    const s = day(cal.startDate) + k * len;
    return { start: iso(s), end: iso(s + len - 1) };
  }
  if (cal.type === "MONTHLY") {
    const anchor = Number(cal.startDate.slice(8, 10));
    const [y, m, d] = date.split("-").map(Number) as [number, number, number];
    const clamp = (yy: number, mm: number) => Math.min(anchor, new Date(Date.UTC(yy, mm, 0)).getUTCDate());
    let sy = y;
    let sm = m;
    if (d < clamp(y, m)) {
      sm -= 1;
      if (sm === 0) {
        sm = 12;
        sy -= 1;
      }
    }
    const start = `${sy}-${String(sm).padStart(2, "0")}-${String(clamp(sy, sm)).padStart(2, "0")}`;
    let ny = sy;
    let nm = sm + 1;
    if (nm === 13) {
      nm = 1;
      ny += 1;
    }
    const next = day(`${ny}-${String(nm).padStart(2, "0")}-${String(clamp(ny, nm)).padStart(2, "0")}`);
    return { start, end: iso(next - 1) };
  }
  return null;
}

/** Save the connection after a successful sign-in. */
export async function completeXeroConnection(orgId: string, userId: string, tokens: OAuthTokens): Promise<{ tenantName: string; tenantCount: number }> {
  const tenants = await listTenants(tokens.accessToken);
  if (!tenants.length) throw new XeroError("No Xero organisation was shared. Connect again and choose your organisation.", 400);
  const recs = await loadIntegrations(orgId);
  const keep = tenants.find((t) => t.tenantId === recs.xero.connectedTenantId) ?? tenants[0]!;
  await saveTokens(orgId, "xero", tokens);
  await saveIntegration(
    orgId,
    {
      ...recs.xero,
      provider: "xero",
      connectedTenantId: keep.tenantId,
      connectedTenantName: keep.tenantName,
      connectedAt: new Date().toISOString(),
      settings: { ...recs.xero.settings, xero: { ...recs.xero.settings.xero, tenants } },
    },
    userId,
  );
  return { tenantName: keep.tenantName, tenantCount: tenants.length };
}
