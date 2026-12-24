"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Employee } from "@/lib/domain/workforce";
import { holidayDatesFor, type HolidayGroup } from "@/lib/payroll/au-holidays";
import { resolveWorkplaceIndustry } from "@/lib/workforce/industry-awards";
import { CATEGORY_CODE_KEYS, employmentHeroCsv, genericCsv, myobTimesheetTxt, xeroTimesheetPayload, type BuiltFile } from "@/lib/payroll/export/formats";
import { AWARD_HOUR_RULES, buildPeriodHours, periodBounds, type EmployeePeriodHours, type PayPeriod } from "@/lib/payroll/export/hours";
import { periodFromSearch } from "@/lib/payroll/export/period";
import { requireEmployer, type EmployerContext } from "@/server/auth/session";
import { dataMode, getWorkforceRepo } from "@/server/db";
import { createSupabaseWorkforceRepo } from "@/server/db/supabase-workforce-repo";
import { commit } from "@/server/demo/store";
import { audit } from "@/server/services/audit";
import { loadTimeWindow } from "@/server/queries/time-window";
import { createExport, getExport, listExportItems, loadIntegrations, saveIntegration, saveTokens, updateExport, upsertExportItems, type ProviderSettings } from "@/server/payroll-export/store";
import {
  approveXeroTimesheet,
  calendarPeriodContaining,
  createXeroTimesheet,
  deleteXeroTimesheet,
  findXeroTimesheet,
  xeroCalendars,
  xeroEarningsRates,
  xeroEmployees,
  XeroError,
  XeroSession,
  type XeroCalendar,
  type XeroEarningsRate,
  type XeroEmployee,
} from "@/server/payroll-export/xero";
import { run, UserFacingError, type ActionResult } from "./result";

const Provider = z.enum(["xero", "employment_hero", "myob", "generic"]);
const Codes = z.object(Object.fromEntries(CATEGORY_CODE_KEYS.map((k) => [k, z.string().max(100).optional()])) as Record<(typeof CATEGORY_CODE_KEYS)[number], z.ZodOptional<z.ZodString>>).partial();
const PeriodInput = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  days: z
    .number()
    .int()
    .refine((d) => [7, 14, 28].includes(d)),
});

/** Public holidays to start from: the organisation's holiday state (Victoria if none), 2026 and 2027. Edit them on the export page. */
export async function defaultHolidays(group?: string): Promise<string[]> {
  const known: HolidayGroup[] = ["act", "nsw", "nt", "qld", "sa", "tas", "vic", "wa"];
  return holidayDatesFor(known.includes(group as HolidayGroup) ? (group as HolidayGroup) : "vic");
}

/** Award rules for a timesheet: its workplace's industry, else the organisation's. */
export async function awardRulesFor(org: EmployerContext["org"]) {
  const byLabel = new Map((org.workplaces ?? []).map((w) => [w.label.trim().toLowerCase(), w.industry]));
  const fallback = resolveWorkplaceIndustry(org)?.id ?? "other";
  return (t: { workplaceLabel?: string }) => {
    const industry = byLabel.get((t.workplaceLabel ?? "").trim().toLowerCase()) ?? fallback;
    return AWARD_HOUR_RULES[industry === "retail" || industry === "hospitality" || industry === "restaurants" ? industry : "other"];
  };
}

/** Holiday state from the organisation's time zone (Australia/Sydney → NSW, Melbourne → VIC …). */
function payrollHolidayGroup(ctx: EmployerContext): string | undefined {
  const city = timeZone(ctx).split("/")[1]?.toLowerCase();
  const map: Record<string, string> = { melbourne: "vic", sydney: "nsw", brisbane: "qld", adelaide: "sa", perth: "wa", hobart: "tas", darwin: "nt", canberra: "act" };
  return city ? map[city] : undefined;
}

function timeZone(ctx: EmployerContext) {
  return ctx.org.settings.timezone || "Australia/Melbourne";
}

function writeRepo() {
  return dataMode() === "demo" ? getWorkforceRepo() : createSupabaseWorkforceRepo({ useServiceRole: true });
}

async function holidaysFor(orgId: string, group?: string): Promise<Set<string>> {
  const recs = await loadIntegrations(orgId);
  const saved = recs.generic.settings.holidays;
  // Saved lists from before 2027 dates existed get the new year's dates added.
  if (saved && !saved.some((d) => d >= "2027-04-01")) return new Set([...saved, ...(await defaultHolidays(group)).filter((d) => d > (saved.at(-1) ?? ""))]);
  return new Set(saved ?? (await defaultHolidays(group)));
}

// Settings ------------------------------------------------------------------------

const SettingsInput = z.object({
  provider: Provider,
  ehMode: z.enum(["shifts", "categories"]).optional(),
  categoryCodes: Codes.optional(),
  holidays: z
    .array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/))
    .max(200)
    .optional(),
  xero: z.object({ payrollCalendarId: z.string().max(60).optional(), earningsRateIds: Codes.optional(), approveInXero: z.boolean().optional(), tenantId: z.string().max(60).optional() }).optional(),
});

export async function savePayrollExportSettings(input: z.input<typeof SettingsInput>): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const ctx = await requireEmployer("payroll:manage_data");
    const v = SettingsInput.parse(input);
    const recs = await loadIntegrations(ctx.org.id);
    const rec = recs[v.provider];
    const settings: ProviderSettings = { ...rec.settings };
    if (v.ehMode) settings.ehMode = v.ehMode;
    if (v.categoryCodes) settings.categoryCodes = Object.fromEntries(Object.entries(v.categoryCodes).map(([k, s]) => [k, s?.trim() || undefined]));
    let { connectedTenantId, connectedTenantName } = rec;
    if (v.xero) {
      const tenant = v.xero.tenantId ? settings.xero?.tenants?.find((t) => t.tenantId === v.xero!.tenantId) : undefined;
      if (v.xero.tenantId && !tenant) throw new UserFacingError("That Xero organisation isn't connected.");
      if (tenant) {
        connectedTenantId = tenant.tenantId;
        connectedTenantName = tenant.tenantName;
      }
      settings.xero = {
        ...settings.xero,
        ...(v.xero.payrollCalendarId !== undefined ? { payrollCalendarId: v.xero.payrollCalendarId || undefined } : {}),
        ...(v.xero.earningsRateIds ? { earningsRateIds: v.xero.earningsRateIds } : {}),
        ...(v.xero.approveInXero !== undefined ? { approveInXero: v.xero.approveInXero } : {}),
      };
    }
    await saveIntegration(ctx.org.id, { ...rec, settings, connectedTenantId, connectedTenantName });
    if (v.holidays) {
      const g = recs.generic;
      await saveIntegration(ctx.org.id, { ...g, settings: { ...g.settings, holidays: [...new Set(v.holidays)].sort() } });
    }
    audit({ orgId: ctx.org.id, actorId: ctx.user.id, action: "payroll.export_settings_saved", targetType: "organisation", targetId: ctx.org.id, detail: v.provider });
    revalidatePath("/employer/time/export");
  });
}

const PayrollIdInput = z.object({ employeeId: z.string().min(1), provider: Provider, externalId: z.string().trim().max(100) });

/** Set (or clear) one person's ID in a payroll system. */
export async function setEmployeePayrollId(input: z.input<typeof PayrollIdInput>): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const ctx = await requireEmployer("payroll:manage_data");
    const v = PayrollIdInput.parse(input);
    const repo = writeRepo();
    const e = await repo.getEmployee(ctx.org.id, v.employeeId);
    if (!e) throw new UserFacingError("Employee not found.");
    const payrollIds = { ...(e.payrollIds ?? {}) };
    if (v.externalId) payrollIds[v.provider] = v.externalId;
    else delete payrollIds[v.provider];
    await repo.upsertEmployee({ ...e, payrollIds, version: e.version + 1, updatedAt: new Date().toISOString() }, { expectedVersion: e.version });
    if (dataMode() === "demo") commit();
    revalidatePath("/employer/time/export");
  });
}

// File exports ----------------------------------------------------------------------

async function periodHours(ctx: EmployerContext, period: PayPeriod) {
  const { fromIso, toIso } = periodBounds(period);
  const window = await loadTimeWindow(ctx.org.id, fromIso, toIso);
  const hours = buildPeriodHours({
    period,
    employees: window.employees,
    timesheets: window.timesheets,
    holidays: await holidaysFor(ctx.org.id, payrollHolidayGroup(ctx)),
    rulesFor: await awardRulesFor(ctx.org),
  });
  const notApproved = window.timesheets.filter((t) => t.status === "submitted").length;
  return { hours, notApproved, employees: window.employees };
}

export interface FileExportResult extends BuiltFile {
  exportId: string;
  employeeCount: number;
  totalMinutes: number;
  notApproved: number;
}

const FileInput = PeriodInput.extend({ provider: z.enum(["employment_hero", "myob", "generic"]) });

/** Build the import file for Employment Hero, MYOB or any payroll system, and record the export. */
export async function exportPayrollFile(input: z.input<typeof FileInput>): Promise<ActionResult<FileExportResult>> {
  return run(async () => {
    const ctx = await requireEmployer("payroll:calculate");
    const v = FileInput.parse(input);
    const period = periodFromSearch({ from: v.from, days: String(v.days) }, timeZone(ctx));
    const { hours, notApproved } = await periodHours(ctx, period);
    if (!hours.length) throw new UserFacingError("There are no approved hours in this period. Approve timesheets first.");
    const settings = (await loadIntegrations(ctx.org.id))[v.provider].settings;
    const file =
      v.provider === "employment_hero"
        ? employmentHeroCsv(hours, period, { ehMode: settings.ehMode, categoryCodes: settings.categoryCodes })
        : v.provider === "myob"
          ? myobTimesheetTxt(hours, period, { categoryCodes: settings.categoryCodes })
          : genericCsv(hours, period);
    const included = hours.filter((h) => !file.missing.some((m) => m.employeeId === h.employeeId));
    const totalMinutes = included.reduce((a, h) => a + h.totalMinutes, 0);
    const rec = await createExport(ctx.org.id, {
      provider: v.provider,
      periodStart: period.start,
      periodEnd: period.end,
      status: file.missing.length ? "partial" : "completed",
      employeeCount: included.length,
      totalMinutes,
      fileName: file.fileName,
      summary: { missing: file.missing, rows: file.rowCount, notApproved },
      createdBy: ctx.user.id,
      createdByName: ctx.user.name,
      completedAt: new Date().toISOString(),
    });
    await upsertExportItems(
      ctx.org.id,
      hours.map((h) => {
        const miss = file.missing.find((m) => m.employeeId === h.employeeId);
        return { exportId: rec.id, employeeId: h.employeeId, externalEmployeeId: h.payrollIds?.[v.provider], status: miss ? "skipped" : "sent", minutes: h.totalMinutes, error: miss?.reason };
      }),
    );
    audit({
      orgId: ctx.org.id,
      actorId: ctx.user.id,
      action: "payroll.exported",
      targetType: "organisation",
      targetId: ctx.org.id,
      detail: `${v.provider} ${period.start}–${period.end}: ${included.length} people`,
    });
    revalidatePath("/employer/time/export");
    return { ...file, exportId: rec.id, employeeCount: included.length, totalMinutes, notApproved };
  });
}

// Xero ------------------------------------------------------------------------------

export interface XeroOverview {
  tenantName: string;
  tenants: { tenantId: string; tenantName: string }[];
  calendars: XeroCalendar[];
  earningsRates: XeroEarningsRate[];
  employees: XeroEmployee[];
}

function xeroFailure(err: unknown): never {
  if (err instanceof XeroError) throw new UserFacingError(err.message);
  throw err;
}

/** What the connected Xero organisation has: pay calendars, earnings rates and employees. */
export async function loadXeroOverview(): Promise<ActionResult<XeroOverview>> {
  return run(async () => {
    const ctx = await requireEmployer("payroll:view");
    try {
      const s = await XeroSession.open(ctx.org.id);
      const [calendars, earningsRates, employees] = await Promise.all([xeroCalendars(s), xeroEarningsRates(s), xeroEmployees(s)]);
      const recs = await loadIntegrations(ctx.org.id);
      return { tenantName: s.tenantName, tenants: recs.xero.settings.xero?.tenants ?? [], calendars, earningsRates, employees: employees.filter((e) => e.status !== "TERMINATED") };
    } catch (err) {
      xeroFailure(err);
    }
  });
}

export async function disconnectXero(): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const ctx = await requireEmployer("payroll:manage_data");
    const rec = (await loadIntegrations(ctx.org.id)).xero;
    await saveTokens(ctx.org.id, "xero", null);
    await saveIntegration(ctx.org.id, { ...rec, connectedTenantId: undefined, connectedTenantName: undefined, connectedAt: undefined });
    audit({ orgId: ctx.org.id, actorId: ctx.user.id, action: "payroll.xero_disconnected", targetType: "organisation", targetId: ctx.org.id, detail: rec.connectedTenantName ?? "" });
    revalidatePath("/employer/time/export");
  });
}

const norm = (s: string | undefined) => (s ?? "").trim().toLowerCase();

/** Match people to Xero employees: saved Xero ID first, then the same email. Newly matched IDs are saved. */
async function matchXero(ctx: EmployerContext, hours: EmployeePeriodHours[], employees: Employee[], xero: XeroEmployee[]) {
  const byId = new Map(xero.map((x) => [x.employeeId, x]));
  const byEmail = new Map<string, XeroEmployee[]>();
  for (const x of xero) if (x.email) byEmail.set(norm(x.email), [...(byEmail.get(norm(x.email)) ?? []), x]);
  const matched: { hours: EmployeePeriodHours; xero: XeroEmployee }[] = [];
  const unmatched: { employeeId: string; fullName: string; email: string; reason: string }[] = [];
  const toSave: Employee[] = [];
  for (const h of hours) {
    const saved = h.payrollIds?.xero;
    let x = saved ? byId.get(saved) : undefined;
    if (saved && !x) {
      unmatched.push({ employeeId: h.employeeId, fullName: h.fullName, email: h.email, reason: "Saved Xero ID isn't an active employee in Xero" });
      continue;
    }
    if (!x) {
      const candidates = byEmail.get(norm(h.email)) ?? [];
      if (candidates.length === 1) {
        x = candidates[0]!;
        const e = employees.find((emp) => emp.id === h.employeeId);
        if (e) toSave.push({ ...e, payrollIds: { ...(e.payrollIds ?? {}), xero: x.employeeId }, version: e.version + 1, updatedAt: new Date().toISOString() });
      } else {
        unmatched.push({
          employeeId: h.employeeId,
          fullName: h.fullName,
          email: h.email,
          reason: candidates.length > 1 ? "More than one Xero employee has this email" : "No Xero employee with this email",
        });
        continue;
      }
    }
    matched.push({ hours: h, xero: x });
  }
  if (toSave.length) {
    const repo = writeRepo();
    const prior = new Map(employees.map((e) => [e.id, e.version]));
    for (let i = 0; i < toSave.length; i += 10) {
      await Promise.all(toSave.slice(i, i + 10).map((e) => repo.upsertEmployee(e, { expectedVersion: prior.get(e.id) }).catch(() => undefined)));
    }
    if (dataMode() === "demo") commit();
  }
  return { matched, unmatched };
}

export interface XeroPushStart {
  exportId: string;
  period: { start: string; end: string };
  toSend: number;
  unmatched: { employeeId: string; fullName: string; email: string; reason: string }[];
  otherCalendar: { employeeId: string; fullName: string }[];
  notApproved: number;
}

/**
 * Prepare sending a pay period's approved hours to Xero. The period follows
 * the chosen Xero pay calendar. Nothing is sent yet: continueXeroPush sends in
 * small batches so Xero's limit of 60 calls a minute is respected.
 */
export async function startXeroPush(input: z.input<typeof PeriodInput>): Promise<ActionResult<XeroPushStart>> {
  return run(async () => {
    const ctx = await requireEmployer("payroll:calculate");
    const v = PeriodInput.parse(input);
    const settings = (await loadIntegrations(ctx.org.id)).xero.settings.xero ?? {};
    if (!settings.payrollCalendarId) throw new UserFacingError("Choose the Xero pay calendar first (Xero settings below).");
    try {
      const s = await XeroSession.open(ctx.org.id);
      const [calendars, xeroStaff] = await Promise.all([xeroCalendars(s), xeroEmployees(s)]);
      const cal = calendars.find((c) => c.id === settings.payrollCalendarId);
      if (!cal) throw new UserFacingError("The chosen pay calendar no longer exists in Xero. Choose it again.");
      const span = calendarPeriodContaining(cal, v.from);
      if (!span) throw new UserFacingError(`Xero pay calendar "${cal.name}" (${cal.type.toLowerCase()}) isn't supported. Use a weekly, fortnightly, four-weekly or monthly calendar.`);
      const period: PayPeriod = { ...span, timeZone: timeZone(ctx) };
      const { hours, notApproved, employees } = await periodHours(ctx, period);
      if (!hours.length) throw new UserFacingError("There are no approved hours in this Xero pay period. Approve timesheets first.");
      const { matched, unmatched } = await matchXero(
        ctx,
        hours,
        employees,
        xeroStaff.filter((x) => x.status !== "TERMINATED"),
      );
      const sameCal = matched.filter((m) => !m.xero.payrollCalendarId || m.xero.payrollCalendarId === cal.id);
      const otherCalendar = matched.filter((m) => m.xero.payrollCalendarId && m.xero.payrollCalendarId !== cal.id).map((m) => ({ employeeId: m.hours.employeeId, fullName: m.hours.fullName }));
      const rec = await createExport(ctx.org.id, {
        provider: "xero",
        periodStart: period.start,
        periodEnd: period.end,
        status: "pushing",
        employeeCount: sameCal.length,
        totalMinutes: sameCal.reduce((a, m) => a + m.hours.totalMinutes, 0),
        summary: { calendarId: cal.id, calendarName: cal.name, tenantName: s.tenantName, unmatched, otherCalendar, notApproved, approveInXero: !!settings.approveInXero },
        createdBy: ctx.user.id,
        createdByName: ctx.user.name,
      });
      await upsertExportItems(ctx.org.id, [
        ...sameCal.map((m) => ({ exportId: rec.id, employeeId: m.hours.employeeId, externalEmployeeId: m.xero.employeeId, status: "pending" as const, minutes: m.hours.totalMinutes })),
        ...unmatched.map((u) => ({
          exportId: rec.id,
          employeeId: u.employeeId,
          status: "skipped" as const,
          minutes: hours.find((h) => h.employeeId === u.employeeId)?.totalMinutes ?? 0,
          error: u.reason,
        })),
        ...otherCalendar.map((o) => ({
          exportId: rec.id,
          employeeId: o.employeeId,
          status: "skipped" as const,
          minutes: hours.find((h) => h.employeeId === o.employeeId)?.totalMinutes ?? 0,
          error: "On a different pay calendar in Xero",
        })),
      ]);
      return { exportId: rec.id, period: span, toSend: sameCal.length, unmatched, otherCalendar, notApproved };
    } catch (err) {
      xeroFailure(err);
    }
  });
}

export interface XeroPushProgress {
  sent: number;
  approved: number;
  failed: number;
  skipped: number;
  remaining: number;
  /** Wait this long before the next batch (Xero's rate limit). */
  waitMs: number;
  done: boolean;
  errors: { fullName: string; error: string }[];
}

/** Each run makes at most this many Xero calls (create, delete a draft to replace, approve). */
const CALL_BUDGET = 24;

export async function continueXeroPush(input: { exportId: string }): Promise<ActionResult<XeroPushProgress>> {
  return run(async () => {
    const ctx = await requireEmployer("payroll:calculate");
    const exp = await getExport(ctx.org.id, z.string().min(1).parse(input.exportId));
    if (!exp || exp.provider !== "xero") throw new UserFacingError("Export not found.");
    const summary = exp.summary as { calendarId: string; approveInXero?: boolean };
    const items = await listExportItems(ctx.org.id, exp.id);
    const pending = items.filter((i) => i.status === "pending");
    let waitMs = 0;
    if (pending.length) {
      const period: PayPeriod = { start: exp.periodStart, end: exp.periodEnd, timeZone: timeZone(ctx) };
      const { hours } = await periodHours(ctx, period);
      const byEmployee = new Map(hours.map((h) => [h.employeeId, h]));
      const s = await XeroSession.open(ctx.org.id).catch(xeroFailure);
      const xeroStaff = new Map((await xeroEmployees(s).catch(xeroFailure)).map((x) => [x.employeeId, x]));
      const rates = (await loadIntegrations(ctx.org.id)).xero.settings.xero?.earningsRateIds ?? {};
      let calls = 2;
      const updates: typeof items = [];
      for (const item of pending) {
        if (calls + 3 > CALL_BUDGET) break;
        const h = byEmployee.get(item.employeeId);
        const x = item.externalEmployeeId ? xeroStaff.get(item.externalEmployeeId) : undefined;
        if (!h || !x) {
          updates.push({ ...item, status: "skipped", error: !h ? "No approved hours any more" : "Not found in Xero any more" });
          continue;
        }
        const ordinary = rates.ordinary || x.ordinaryEarningsRateId;
        if (!ordinary) {
          updates.push({ ...item, status: "failed", error: "No ordinary earnings rate in this person's Xero pay template" });
          continue;
        }
        try {
          calls++;
          const existing = await findXeroTimesheet(s, x.employeeId, summary.calendarId, exp.periodStart);
          if (existing && existing.status !== "Draft") {
            updates.push({ ...item, status: "skipped", externalRef: existing.timesheetID, error: `Already ${existing.status.toLowerCase()} in Xero. Change it in Xero if needed.` });
            continue;
          }
          if (existing) {
            calls++;
            await deleteXeroTimesheet(s, existing.timesheetID);
          }
          const body = xeroTimesheetPayload({ hours: h, xeroEmployeeId: x.employeeId, payrollCalendarId: summary.calendarId, period, ordinaryEarningsRateId: ordinary, earningsRateIds: rates });
          calls++;
          const created = await createXeroTimesheet(s, body, `${exp.id}:${item.employeeId}`);
          let status: "sent" | "approved" = "sent";
          if (summary.approveInXero) {
            calls++;
            await approveXeroTimesheet(s, created.timesheetID);
            status = "approved";
          }
          updates.push({ ...item, status, externalRef: created.timesheetID, minutes: h.totalMinutes, error: undefined });
        } catch (err) {
          if (err instanceof XeroError && err.status === 429) {
            waitMs = err.retryAfterMs ?? 60_000;
            break;
          }
          if (err instanceof XeroError && err.reconnect) {
            await upsertExportItems(ctx.org.id, updates);
            throw new UserFacingError(err.message);
          }
          updates.push({ ...item, status: "failed", error: err instanceof Error ? err.message : "Xero refused this timesheet" });
        }
      }
      await upsertExportItems(ctx.org.id, updates);
      // Space batches out: roughly CALL_BUDGET calls per 30 seconds stays under 60 a minute.
      if (!waitMs) waitMs = 30_000;
    }
    const after = await listExportItems(ctx.org.id, exp.id);
    const count = (st: string) => after.filter((i) => i.status === st).length;
    const remaining = count("pending");
    const done = remaining === 0;
    if (done) {
      const failed = count("failed");
      await updateExport(ctx.org.id, exp.id, { status: failed === after.length ? "failed" : failed || count("skipped") ? "partial" : "completed", completedAt: new Date().toISOString() });
      audit({
        orgId: ctx.org.id,
        actorId: ctx.user.id,
        action: "payroll.xero_pushed",
        targetType: "organisation",
        targetId: ctx.org.id,
        detail: `${exp.periodStart}–${exp.periodEnd}: ${count("sent") + count("approved")} sent, ${failed} failed`,
      });
      revalidatePath("/employer/time/export");
    }
    const names = new Map((await loadTimeWindow(ctx.org.id, new Date(0).toISOString(), new Date(1).toISOString())).employees.map((e) => [e.id, e.fullName]));
    return {
      sent: count("sent"),
      approved: count("approved"),
      failed: count("failed"),
      skipped: count("skipped"),
      remaining,
      waitMs: done ? 0 : waitMs,
      done,
      errors: after.filter((i) => i.status === "failed").map((i) => ({ fullName: names.get(i.employeeId) ?? "Team member", error: i.error ?? "" })),
    };
  });
}
