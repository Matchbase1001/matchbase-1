"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { clampUnpaidMeal, workplaceIndustryById } from "@/lib/workforce/industry-awards";
import { daysBetween, payPeriodAt, weekdayName } from "@/lib/payroll/pay-period";
import {
  applyPayrollOrgSettings,
  type PayrollOrgSettingsPatch,
} from "@/lib/payroll/settings-defaults";
import { AuthorizationError, requireEmployer } from "@/server/auth/session";
import { audit } from "@/server/services/audit";
import { commit, db } from "@/server/demo/store";
import { wf } from "@/server/services/workforce";
import { newId } from "@/server/util/ids";
import { run, UserFacingError, type ActionResult } from "./result";

const PatchSchema = z
  .object({
    bankAccount: z.string().optional(),
    payg: z.string().optional(),
    wagesExpense: z.string().optional(),
    wagesPayable: z.string().optional(),
    superLiability: z.string().optional(),
    superExpense: z.string().optional(),
    employeeGroups: z.string().optional(),
    timesheetCategories: z.string().optional(),
    showAnnualSalary: z.boolean().optional(),
    showEmploymentBasis: z.boolean().optional(),
    helpBannerHidden: z.boolean().optional(),
    setupBannerHidden: z.boolean().optional(),
  })
  .strict();

async function requirePayrollSettingsAccess() {
  const ctx = await requireEmployer();
  if (!ctx.can("payroll:manage_data") && !ctx.can("settings:manage")) {
    throw new AuthorizationError(
      "Your access doesn't include permission to manage payroll settings (payroll:manage_data or settings:manage).",
    );
  }
  return ctx;
}

/** Persists organisation payroll settings into the demo store. */
export async function updatePayrollOrgSettings(
  input: PayrollOrgSettingsPatch,
): Promise<ActionResult<{ changedKeys: string[] }>> {
  return run(async () => {
    const ctx = await requirePayrollSettingsAccess();
    const parsed = PatchSchema.safeParse(input);
    if (!parsed.success) throw new UserFacingError(parsed.error.issues[0]?.message ?? "Invalid payroll settings.");

    const org = db().organisations.find((o) => o.id === ctx.org.id);
    if (!org) throw new UserFacingError("Organisation not found.");

    let result: { settings: ReturnType<typeof applyPayrollOrgSettings>["settings"]; changedKeys: string[] };
    try {
      result = applyPayrollOrgSettings({
        current: org.settings.payroll,
        patch: parsed.data,
        at: new Date().toISOString(),
        byUserId: ctx.user.id,
        byName: ctx.user.name,
      });
    } catch (err) {
      throw new UserFacingError(err instanceof Error ? err.message : "Invalid payroll settings.");
    }

    if (!result.changedKeys.length) {
      return { changedKeys: [] };
    }

    org.settings.payroll = result.settings;
    audit({
      orgId: org.id,
      actorId: ctx.user.id,
      action: "payroll.org_settings_updated",
      targetType: "organisation",
      targetId: org.id,
      detail: result.changedKeys.join(", "),
    });
    commit();
    revalidatePath("/employer/payroll/settings");
    revalidatePath("/employer/payroll");
    return { changedKeys: result.changedKeys };
  });
}

const AwardSchema = z.object({
  industryId: z.enum(["retail", "hospitality", "restaurants", "other"]),
  unpaidMealMinutes: z.number().int().min(30).max(60).optional(),
});

/** Saves the workplace industry and, where Fair Work states a range, the unpaid meal length. */
export async function updateWorkplaceAward(input: {
  industryId: "retail" | "hospitality" | "restaurants" | "other";
  unpaidMealMinutes?: number;
}): Promise<ActionResult<{ mealMinutes: number | null }>> {
  return run(async () => {
    const ctx = await requirePayrollSettingsAccess();
    const parsed = AwardSchema.safeParse(input);
    if (!parsed.success) throw new UserFacingError("Choose the industry this workplace operates in.");
    const industry = workplaceIndustryById(parsed.data.industryId);
    if (!industry) throw new UserFacingError("Choose the industry this workplace operates in.");
    const org = db().organisations.find((item) => item.id === ctx.org.id);
    if (!org) throw new UserFacingError("Organisation not found.");
    const meal = industry.mealMax != null ? clampUnpaidMeal(industry, parsed.data.unpaidMealMinutes) : undefined;
    org.industry = industry.label;
    org.settings.workplaceIndustryId = industry.id;
    org.settings.unpaidMealMinutes = meal;
    audit({
      orgId: org.id,
      actorId: ctx.user.id,
      action: "payroll.org_settings_updated",
      targetType: "organisation",
      targetId: org.id,
      detail: meal != null ? `${industry.label} · unpaid meal ${meal} min` : industry.label,
    });
    commit();
    revalidatePath("/employer/payroll/settings");
    revalidatePath("/employer/payroll/timesheets");
    revalidatePath("/candidate/employee");
    return { mealMinutes: meal ?? null };
  });
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function realCalendarDate(iso: string): boolean {
  const match = ISO_DATE.exec(iso);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

const PayFrequencySchema = z.object({
  frequency: z.enum(["weekly", "fortnightly", "monthly"]),
  label: z.string().trim().min(1).max(60),
  periodStart: z.string().regex(ISO_DATE),
  paymentDate: z.string().regex(ISO_DATE),
});

function revalidatePayCalendars() {
  revalidatePath("/employer/payroll/settings");
  revalidatePath("/employer/payroll/pay-runs");
  revalidatePath("/employer/payroll/employees");
  revalidatePath("/employer/payroll");
}

/** Adds a weekly, fortnightly, or monthly pay calendar. The first one is applied to employees who have none. */
export async function createPayFrequency(input: {
  frequency: "weekly" | "fortnightly" | "monthly";
  label: string;
  periodStart: string;
  paymentDate: string;
}): Promise<ActionResult<{ id: string; assignedEmployees: number }>> {
  return run(async () => {
    const ctx = await requirePayrollSettingsAccess();
    const parsed = PayFrequencySchema.safeParse(input);
    if (!parsed.success) throw new UserFacingError("Enter a name, a pay period, a start date, and a payment date.");
    const { frequency, label, periodStart, paymentDate } = parsed.data;
    if (!realCalendarDate(periodStart) || !realCalendarDate(paymentDate)) {
      throw new UserFacingError("Enter a real start date and payment date.");
    }
    const first = payPeriodAt({ frequency, periodAnchor: periodStart, paymentAnchor: paymentDate }, 0);
    if (!first) throw new UserFacingError("Enter the first pay period.");
    if (paymentDate < first.start) {
      throw new UserFacingError("The payment date has to be on or after the first day of the pay period.");
    }
    if (daysBetween(first.end, paymentDate) > 62) {
      throw new UserFacingError("The payment date has to fall within 62 days after the pay period ends.");
    }

    const state = wf();
    const orgSchedules = state.paySchedules!.filter((schedule) => schedule.orgId === ctx.org.id);
    if (orgSchedules.length >= 12) throw new UserFacingError("This workplace already has 12 pay frequencies.");
    if (orgSchedules.some((schedule) => schedule.label.trim().toLowerCase() === label.toLowerCase())) {
      throw new UserFacingError("A pay frequency with that name already exists.");
    }

    const id = newId("sch");
    const isFirst = orgSchedules.length === 0;
    state.paySchedules!.push({
      id,
      orgId: ctx.org.id,
      label,
      frequency,
      payDay: weekdayName(paymentDate),
      periodAnchor: periodStart,
      paymentAnchor: paymentDate,
    });

    let assignedEmployees = 0;
    if (isFirst) {
      const now = new Date().toISOString();
      for (const profile of state.payrollProfiles ?? []) {
        if (profile.orgId !== ctx.org.id || profile.payScheduleId) continue;
        profile.payScheduleId = id;
        profile.updatedAt = now;
        profile.version += 1;
        assignedEmployees += 1;
      }
    }

    audit({
      orgId: ctx.org.id,
      actorId: ctx.user.id,
      action: "payroll.pay_schedule_created",
      targetType: "pay_schedule",
      targetId: id,
      detail: `${label} · ${frequency} · ${first.start}–${first.end} · paid ${paymentDate}`,
    });
    commit();
    revalidatePayCalendars();
    return { id, assignedEmployees };
  });
}

/** Removes a pay calendar that no pay run has used. Employees on it are left without a frequency. */
export async function deletePayFrequency(input: { id: string }): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requirePayrollSettingsAccess();
    const id = input.id?.trim();
    if (!id) throw new UserFacingError("Choose a pay frequency to remove.");
    const state = wf();
    const schedule = state.paySchedules!.find((item) => item.id === id && item.orgId === ctx.org.id);
    if (!schedule) throw new UserFacingError("That pay frequency is no longer on this workplace.");
    const usedByRun = (state.payRuns ?? []).some((payRun) => payRun.orgId === ctx.org.id && payRun.payScheduleId === id);
    if (usedByRun) {
      throw new UserFacingError("This pay frequency is already used by a pay run, so it stays in place.");
    }
    state.paySchedules = state.paySchedules!.filter((item) => item.id !== id);
    const now = new Date().toISOString();
    for (const profile of state.payrollProfiles ?? []) {
      if (profile.orgId === ctx.org.id && profile.payScheduleId === id) {
        profile.payScheduleId = undefined;
        profile.updatedAt = now;
        profile.version += 1;
      }
    }
    audit({
      orgId: ctx.org.id,
      actorId: ctx.user.id,
      action: "payroll.pay_schedule_removed",
      targetType: "pay_schedule",
      targetId: id,
      detail: schedule.label,
    });
    commit();
    revalidatePayCalendars();
    return undefined;
  });
}
