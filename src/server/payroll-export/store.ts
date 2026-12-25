import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { env } from "@/config/env";
import type { CategoryCodes, ExportProvider } from "@/lib/payroll/export/formats";
import { dataMode } from "@/server/db";
import { StorageError } from "@/server/db/errors";
import { commit, db } from "@/server/demo/store";
import { serviceClient } from "@/server/supabase/clients";

/**
 * Payroll export settings, the Xero connection, and the export log.
 * Live: Supabase tables from migration 20261221000001 (service role, after the
 * caller's permission check). Demo: kept in the demo store.
 */

export interface XeroSettings {
  tenants?: { tenantId: string; tenantName: string }[];
  payrollCalendarId?: string;
  /** Earnings rate per pay category; ordinary falls back to each person's ordinary rate in Xero. */
  earningsRateIds?: CategoryCodes;
  /** Approve the timesheets in Xero as they are sent (otherwise they arrive as drafts). */
  approveInXero?: boolean;
}

export interface ProviderSettings {
  ehMode?: "shifts" | "categories";
  categoryCodes?: CategoryCodes;
  xero?: XeroSettings;
  /** Organisation-wide: public holiday dates (YYYY-MM-DD), stored on the "generic" record. */
  holidays?: string[];
}

export interface IntegrationRecord {
  provider: ExportProvider;
  settings: ProviderSettings;
  connectedTenantId?: string;
  connectedTenantName?: string;
  connectedAt?: string;
}

export interface ExportRecord {
  id: string;
  provider: ExportProvider;
  periodStart: string;
  periodEnd: string;
  status: "created" | "pushing" | "completed" | "partial" | "failed";
  employeeCount: number;
  totalMinutes: number;
  fileName?: string;
  summary: Record<string, unknown>;
  createdBy?: string;
  createdByName?: string;
  createdAt: string;
  completedAt?: string;
}

export interface ExportItemRecord {
  exportId: string;
  employeeId: string;
  externalEmployeeId?: string;
  externalRef?: string;
  status: "pending" | "sent" | "approved" | "skipped" | "failed";
  minutes: number;
  error?: string;
}

type DemoPayroll = {
  integrations: (IntegrationRecord & { orgId: string })[];
  secrets: { orgId: string; provider: string; encrypted: string; expiresAt?: string }[];
  exports: (ExportRecord & { orgId: string })[];
  items: (ExportItemRecord & { orgId: string })[];
};

function demo(): DemoPayroll {
  const state = db() as unknown as { payrollExport?: DemoPayroll };
  state.payrollExport ??= { integrations: [], secrets: [], exports: [], items: [] };
  return state.payrollExport;
}

const live = () => dataMode() !== "demo";

function fail(what: string, error: { message: string } | null): never {
  throw new StorageError(`Failed to ${what}: ${error?.message ?? "unknown error"}`, "unavailable", { cause: error });
}

export async function loadIntegrations(orgId: string): Promise<Record<ExportProvider, IntegrationRecord>> {
  const base: Record<ExportProvider, IntegrationRecord> = {
    xero: { provider: "xero", settings: {} },
    employment_hero: { provider: "employment_hero", settings: {} },
    myob: { provider: "myob", settings: {} },
    generic: { provider: "generic", settings: {} },
  };
  if (!live()) {
    for (const r of demo().integrations.filter((i) => i.orgId === orgId)) base[r.provider] = r;
    return base;
  }
  const { data, error } = await serviceClient().from("payroll_integrations").select("*").eq("org_id", orgId);
  if (error) fail("load payroll settings", error);
  for (const row of data ?? []) {
    const provider = row.provider as ExportProvider;
    base[provider] = {
      provider,
      settings: (row.settings ?? {}) as ProviderSettings,
      connectedTenantId: row.connected_tenant_id ?? undefined,
      connectedTenantName: row.connected_tenant_name ?? undefined,
      connectedAt: row.connected_at ?? undefined,
    };
  }
  return base;
}

export async function saveIntegration(orgId: string, rec: IntegrationRecord, connectedBy?: string): Promise<void> {
  if (!live()) {
    const list = demo().integrations;
    const i = list.findIndex((x) => x.orgId === orgId && x.provider === rec.provider);
    if (i >= 0) list[i] = { ...rec, orgId };
    else list.push({ ...rec, orgId });
    commit();
    return;
  }
  const { error } = await serviceClient()
    .from("payroll_integrations")
    .upsert(
      {
        org_id: orgId,
        provider: rec.provider,
        settings: rec.settings,
        connected_tenant_id: rec.connectedTenantId ?? null,
        connected_tenant_name: rec.connectedTenantName ?? null,
        connected_at: rec.connectedAt ?? null,
        ...(connectedBy ? { connected_by: connectedBy } : {}),
        updated_at: new Date().toISOString(),
      },
      { onConflict: "org_id,provider" },
    );
  if (error) fail("save payroll settings", error);
}

// Tokens -------------------------------------------------------------------

export interface OAuthTokens {
  accessToken: string;
  refreshToken: string;
  /** ISO instant the access token stops working. */
  expiresAt: string;
}

const key = () => createHash("sha256").update(`${env.SESSION_SECRET}:payroll-integration-tokens:v1`).digest();

export function encryptTokens(t: OAuthTokens): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(t), "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), body.toString("base64url")].join(".");
}

export function decryptTokens(s: string): OAuthTokens {
  const [v, iv, tag, body] = s.split(".");
  if (v !== "v1" || !iv || !tag || !body) throw new Error("Unreadable stored tokens.");
  const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return JSON.parse(Buffer.concat([decipher.update(Buffer.from(body, "base64url")), decipher.final()]).toString("utf8")) as OAuthTokens;
}

export async function saveTokens(orgId: string, provider: ExportProvider | "square", t: OAuthTokens | null): Promise<void> {
  if (!live()) {
    const list = demo().secrets;
    const i = list.findIndex((x) => x.orgId === orgId && x.provider === provider);
    if (i >= 0) list.splice(i, 1);
    if (t) list.push({ orgId, provider, encrypted: encryptTokens(t), expiresAt: t.expiresAt });
    commit();
    return;
  }
  const sb = serviceClient();
  if (!t) {
    const { error } = await sb.from("payroll_integration_secrets").delete().eq("org_id", orgId).eq("provider", provider);
    if (error) fail("remove the connection", error);
    return;
  }
  const { error } = await sb
    .from("payroll_integration_secrets")
    .upsert({ org_id: orgId, provider, encrypted_tokens: encryptTokens(t), expires_at: t.expiresAt, updated_at: new Date().toISOString() }, { onConflict: "org_id,provider" });
  if (error) fail("save the connection", error);
}

export async function loadTokens(orgId: string, provider: ExportProvider | "square"): Promise<OAuthTokens | null> {
  if (!live()) {
    const s = demo().secrets.find((x) => x.orgId === orgId && x.provider === provider);
    return s ? decryptTokens(s.encrypted) : null;
  }
  const { data, error } = await serviceClient().from("payroll_integration_secrets").select("encrypted_tokens").eq("org_id", orgId).eq("provider", provider).maybeSingle();
  if (error) fail("load the connection", error);
  return data ? decryptTokens(String(data.encrypted_tokens)) : null;
}

// Export log -----------------------------------------------------------------

function exportFromRow(r: Record<string, unknown>): ExportRecord {
  return {
    id: String(r.id),
    provider: r.provider as ExportProvider,
    periodStart: String(r.period_start),
    periodEnd: String(r.period_end),
    status: r.status as ExportRecord["status"],
    employeeCount: Number(r.employee_count ?? 0),
    totalMinutes: Number(r.total_minutes ?? 0),
    fileName: (r.file_name as string) ?? undefined,
    summary: (r.summary as Record<string, unknown>) ?? {},
    createdBy: (r.created_by as string) ?? undefined,
    createdByName: ((r.summary as Record<string, unknown>)?.createdByName as string) ?? undefined,
    createdAt: String(r.created_at),
    completedAt: (r.completed_at as string) ?? undefined,
  };
}

export async function createExport(orgId: string, rec: Omit<ExportRecord, "id" | "createdAt">): Promise<ExportRecord> {
  const createdAt = new Date().toISOString();
  if (!live()) {
    const full = { ...rec, id: `pex_${randomBytes(6).toString("hex")}`, createdAt, orgId };
    demo().exports.unshift(full);
    commit();
    return full;
  }
  const { data, error } = await serviceClient()
    .from("payroll_exports")
    .insert({
      org_id: orgId,
      provider: rec.provider,
      period_start: rec.periodStart,
      period_end: rec.periodEnd,
      status: rec.status,
      employee_count: rec.employeeCount,
      total_minutes: rec.totalMinutes,
      file_name: rec.fileName ?? null,
      summary: { ...rec.summary, createdByName: rec.createdByName },
      created_by: rec.createdBy ?? null,
      completed_at: rec.completedAt ?? null,
    })
    .select("*")
    .single();
  if (error) fail("record the export", error);
  return exportFromRow(data as Record<string, unknown>);
}

export async function updateExport(orgId: string, id: string, patch: Partial<Pick<ExportRecord, "status" | "summary" | "completedAt">>): Promise<void> {
  if (!live()) {
    const e = demo().exports.find((x) => x.orgId === orgId && x.id === id);
    if (e) Object.assign(e, patch);
    commit();
    return;
  }
  const row: Record<string, unknown> = {};
  if (patch.status) row.status = patch.status;
  if (patch.summary) row.summary = patch.summary;
  if (patch.completedAt) row.completed_at = patch.completedAt;
  const { error } = await serviceClient().from("payroll_exports").update(row).eq("org_id", orgId).eq("id", id);
  if (error) fail("update the export", error);
}

export async function getExport(orgId: string, id: string): Promise<ExportRecord | null> {
  if (!live()) return demo().exports.find((x) => x.orgId === orgId && x.id === id) ?? null;
  const { data, error } = await serviceClient().from("payroll_exports").select("*").eq("org_id", orgId).eq("id", id).maybeSingle();
  if (error) fail("load the export", error);
  return data ? exportFromRow(data as Record<string, unknown>) : null;
}

export async function listExports(orgId: string, limit = 30): Promise<ExportRecord[]> {
  if (!live())
    return demo()
      .exports.filter((x) => x.orgId === orgId)
      .slice(0, limit);
  const { data, error } = await serviceClient().from("payroll_exports").select("*").eq("org_id", orgId).order("created_at", { ascending: false }).limit(limit);
  if (error) fail("load exports", error);
  return (data ?? []).map((r) => exportFromRow(r as Record<string, unknown>));
}

export async function listExportItems(orgId: string, exportId: string): Promise<ExportItemRecord[]> {
  if (!live()) return demo().items.filter((x) => x.orgId === orgId && x.exportId === exportId);
  const out: ExportItemRecord[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await serviceClient()
      .from("payroll_export_items")
      .select("*")
      .eq("org_id", orgId)
      .eq("export_id", exportId)
      .order("id")
      .range(from, from + 999);
    if (error) fail("load export items", error);
    const rows = (data ?? []) as Record<string, unknown>[];
    out.push(
      ...rows.map((r) => ({
        exportId: String(r.export_id),
        employeeId: String(r.employee_id),
        externalEmployeeId: (r.external_employee_id as string) ?? undefined,
        externalRef: (r.external_ref as string) ?? undefined,
        status: r.status as ExportItemRecord["status"],
        minutes: Number(r.minutes ?? 0),
        error: (r.error as string) ?? undefined,
      })),
    );
    if (rows.length < 1000) return out;
  }
}

export async function upsertExportItems(orgId: string, items: ExportItemRecord[]): Promise<void> {
  if (!items.length) return;
  if (!live()) {
    const list = demo().items;
    for (const it of items) {
      const i = list.findIndex((x) => x.orgId === orgId && x.exportId === it.exportId && x.employeeId === it.employeeId);
      if (i >= 0) list[i] = { ...it, orgId };
      else list.push({ ...it, orgId });
    }
    commit();
    return;
  }
  for (let i = 0; i < items.length; i += 500) {
    const { error } = await serviceClient()
      .from("payroll_export_items")
      .upsert(
        items.slice(i, i + 500).map((it) => ({
          export_id: it.exportId,
          org_id: orgId,
          employee_id: it.employeeId,
          external_employee_id: it.externalEmployeeId ?? null,
          external_ref: it.externalRef ?? null,
          status: it.status,
          minutes: it.minutes,
          error: it.error ?? null,
          updated_at: new Date().toISOString(),
        })),
        { onConflict: "export_id,employee_id" },
      );
    if (error) fail("save export items", error);
  }
}
