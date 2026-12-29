"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { assertJobAccess, AuthorizationError, getSessionUser, requireCandidate, requireEmployer } from "@/server/auth/session";
import { requireUnlocked } from "@/server/auth/passcode";
import { commit, db } from "@/server/demo/store";
import { dataMode, getHiringRepo, getWorkforceRepo, isStorageError } from "@/server/db";
import { listEmploymentsForUser } from "@/server/queries/workplace";
import { planAwardBreaks, workplaceIndustryForOrg } from "@/lib/workforce/award-breaks";
import { workplaceIndustryById } from "@/lib/workforce/industry-awards";
import type { Organisation } from "@/lib/domain/types";
import { baselineIntervalsForPerson, fatalPlacementReason, internalOption, OPERATIONAL_COVERAGE_STATUSES } from "@/lib/workforce/coverage";
import { decideExtraHoursAtomic, validateExtraHoursRequestCreate, withdrawExtraHoursRequest } from "@/lib/workforce/extra-hours";
import { assertWorkplaceRosterScope } from "@/lib/workforce/workplace-scope";
import { builtInSetId, ensureBuiltInSets } from "@/server/demo/access-backfill";
import { newId } from "@/server/util/ids";
import { run as runAction, UserFacingError, type ActionResult } from "./result";
import { withLivePayrollSession } from "@/server/payroll/live-workspace";

async function run<T>(fn: () => Promise<T> | T): Promise<ActionResult<T>> {
  return runAction(() => withLivePayrollSession(fn));
}
import {
  contentHash,
  findOpenEmploymentInWorkspace,
  internalOptions,
  ONBOARDING_TASK_DEFS,
  outbox,
  queueGapAlerts,
  readinessFor,
  seedOnboarding,
  shiftGaps,
  syncTimesheetFromConfirmedAssignment,
  voidRosterTimesheetsForShift,
  wf,
  workforceAudit,
} from "@/server/services/workforce";
import { buildRosterDraft } from "@/lib/workforce/roster-builder";
import { notify, notifyOrgMembers } from "@/server/services/audit";
import { emitNotification, emitOrgMemberNotifications, recordAuditEvent, resolveNotificationSource } from "@/server/services/notifications";
import { clearWorkplaceNotificationSource, emitEmployeeNotification, emitWorkplaceOrgNotify, recordWorkplaceAudit } from "@/server/services/workplace-notify";
import { extraHoursSourceKey, leaveSourceKey, offerSourceKey, recipientIdempotencyKey, rosterPublishSourceKey } from "@/lib/notifications/idempotency";
import { moveStage } from "@/server/services/clarifications";
import { placeApplicantInPeople } from "@/server/services/place-in-people";
import { calculatePayWithPack, SYNTHETIC_RULE_PACK, UnsupportedPayrollCase } from "@/lib/payroll/calc";
import { holidaysForGroup, type HolidayGroup } from "@/lib/payroll/au-holidays";
import {
  formatLeaveHours,
  heldLeaveHours,
  leaveBucket,
  leaveBucketLabel,
  remainingLeaveHours,
  roundLeaveHours,
} from "@/lib/workforce/leave-balance";
import { deriveTaxScale, isValidTfn, taxWithholdingLabel, tfnDigits, type StudyLoan, type TfnExemptionId } from "@/lib/payroll/tfn";
import { resolveRulePack, selectablePayRunPacks } from "@/lib/payroll/rule-packs/registry";
import { packForcesSyntheticPayRun, type PayEmploymentCategory } from "@/lib/payroll/rule-packs/types";
import { buildCoverPlans, intervalsBeyondBaseline, type PlannerPerson } from "@/lib/workforce/planner";
import { computeCoverage, strictDatedCoverage } from "@/lib/workforce/coverage";
import { addDaysToDate, zonedParts, zonedTimeToUtc } from "@/lib/workforce/intervals";
import { unavailabilityConflict } from "@/lib/workforce/schedule-placement";
import { isSalariedArrangement, resolvePayArrangement } from "@/lib/workforce/payable-time";
import { generateAba } from "@/lib/payroll/aba";
import { createJob } from "./jobs";
import { emptyJobDetails } from "@/lib/jobs/details";
import type { Permission } from "@/lib/access/permissions";
import type { Contract, Employee, ExtraHoursRequest, OffboardingCase, Offer, RecruitmentRequest, ShiftAssignment, ShiftDemand, Timesheet } from "@/lib/domain/workforce";
import {
  employeeScheduleHref,
  employeeTimesheetsHref,
  employeeRequestsHref,
  employeeJobHref,
  employerScheduleHref,
  employerTeamHref,
  employerTimesheetsHref,
  employerPayRunHref,
  employerLeaveHref,
  weekMondayParam,
} from "@/lib/workforce/workplace-hrefs";
import { emptyOffboardingChecklist, planOffboardingExecuteEffects, shouldApplyOffboardingNow } from "@/lib/workforce/offboarding";
import { applyOfferHandoffToEmployee, buildOfferHandoffPreview } from "@/lib/workforce/offer-handoff";
import { applyOffboardingTermination, upsertOffboardingExecuteJob } from "@/server/services/offboarding-execute";
import { compareWhatChangesFingerprint, previewEmploymentTermChanges, previewLeaveDecisionChanges, STALE_WHAT_CHANGES_MESSAGE, type WhatChangesPreview } from "@/lib/workforce/what-changes";

const now = () => new Date().toISOString();
const findShift = (orgId: string, id: string) => wf().shiftDemands!.find((s) => s.id === id && s.orgId === orgId);
const findEmployee = (orgId: string, id: string) => wf().employees!.find((e) => e.id === id && e.orgId === orgId);

/** The workplace's industry award decides breaks for anyone without their own confirmed arrangement. */
function workplaceBreakContext(org: Organisation, workplaceId: string | undefined) {
  const fromOrg = workplaceIndustryForOrg(org);
  const place = (org.workplaces ?? []).find((w) => w.id === workplaceId);
  const industry = place?.industry ? workplaceIndustryById(place.industry) : fromOrg.industry;
  return { workplaceIndustry: industry, unpaidMealMinutes: fromOrg.unpaidMealMinutes };
}

/** Planned breaks for one person on one stretch of a shift. Never throws: an unplaceable table leaves a note. */
async function personBreakPlan(org: Organisation, workplaceId: string, employee: Employee | undefined, startsAt: string, endsAt: string, timeZone: string) {
  const { confirmationOnDate } = await import("@/lib/workforce/pay-rate");
  const date = zonedParts(startsAt, timeZone).date;
  const applied = employee ? confirmationOnDate(employee.instrumentConfirmation, employee.classificationChanges, date) : null;
  const plan = planAwardBreaks({
    shiftMinutes: Math.max(0, Math.round((new Date(endsAt).getTime() - new Date(startsAt).getTime()) / 60_000)),
    assigned: Boolean(employee),
    confirmation: applied?.confirmation ?? null,
    onDate: date,
    ...workplaceBreakContext(org, workplaceId),
  });
  return {
    plannedBreaks: plan.breaks.map((b) => ({
      startsAt: new Date(new Date(startsAt).getTime() + b.startOffsetMinutes * 60_000).toISOString(),
      endsAt: new Date(new Date(startsAt).getTime() + (b.startOffsetMinutes + b.durationMinutes) * 60_000).toISOString(),
      paid: b.paid,
      kind: b.kind,
    })),
    breakPlanNote: plan.exception ?? plan.basis,
  };
}

/** Notify the person behind an employment record (login user, else linked candidate account). */
function notifyEmployee(employee: Employee, entry: Omit<Parameters<typeof notify>[0], "userId">) {
  const state = wf();
  const userId = employee.userId ?? (employee.candidateId ? state.candidates.find((c) => c.id === employee.candidateId)?.userId : undefined);
  if (!userId) return;
  notify({ ...entry, userId, section: entry.section ?? "my_job" });
}

// ---------------------------------------------------------------- roster
export async function createShift(input: {
  workplaceId: string;
  workplaceLabel: string;
  roleTitle: string;
  date: string;
  startMinutes: number;
  endMinutes: number;
  requiredHeadcount: number;
  requiredSkills: string[];
  /** When creating from an employee cell, keep the shift on that person (proposed). */
  employeeId?: string;
}): Promise<ActionResult<{ shiftId: string; assignmentId?: string; outsideAvailability?: boolean }>> {
  return run(async () => {
    const ctx = await requireEmployer("roster:edit");
    const { addDaysToDate: addDays, zonedTimeToUtc } = await import("@/lib/workforce/intervals");
    // The workplace's own time zone and name (a Perth or Brisbane shop isn't on Sydney time).
    const place = (ctx.org.workplaces ?? []).find((w) => w.id === input.workplaceId);
    const tz = place?.timezone || ctx.org.settings.timezone || "Australia/Sydney";
    const placeLabel = input.workplaceLabel || place?.label || ctx.org.name;
    if (input.endMinutes === input.startMinutes) throw new UserFacingError("The shift starts and ends at the same time. Check the times.");
    // An end time earlier than the start is an overnight shift: it finishes the next morning (10pm to 6am).
    const endMinutes = input.endMinutes < input.startMinutes && input.endMinutes < 1440 ? input.endMinutes + 1440 : input.endMinutes;
    if (endMinutes - input.startMinutes > 16 * 60) throw new UserFacingError("Shifts can be up to 16 hours. Check the start and end times.");
    const startsAt = zonedTimeToUtc(input.date, input.startMinutes, tz).toISOString();
    const endOffset = Math.floor(endMinutes / 1440);
    const endsAt = zonedTimeToUtc(addDays(input.date, endOffset), endMinutes % 1440, tz).toISOString();
    if (new Date(endsAt) <= new Date(startsAt)) throw new UserFacingError("Shift end must be after its start.");

    const workplaceId = input.workplaceId || ctx.org.workplaces?.[0]?.id || "wp_main";
    const knownWorkplace = (ctx.org.workplaces ?? []).some((w) => w.id === workplaceId) || workplaceId === "wp_main";
    if (!knownWorkplace) throw new UserFacingError("Location not found in this organisation.");

    const state = wf();
    // Validate the intended assignee BEFORE any write so a failed submit cannot leave an orphan draft.
    let employee: Employee | undefined;
    let option: ReturnType<typeof internalOptions>[number] | undefined;
    let outsideAvailability = false;
    if (input.employeeId) {
      employee = findEmployee(ctx.org.id, input.employeeId);
      if (!employee) throw new UserFacingError("Employee not found in this organisation.");
      if (employee.status !== "active") {
        throw new UserFacingError("Only active team members can be scheduled. Make them active from Onboarding first.");
      }
      const unavailable = unavailabilityConflict({
        employeeName: employee.fullName,
        availability: employee.availability,
        startsAt,
        endsAt,
        timeZone: tz,
      });
      if (unavailable) throw new UserFacingError(unavailable);
      const probe: ShiftDemand = {
        id: "probe",
        orgId: ctx.org.id,
        workplaceId,
        workplaceLabel: placeLabel,
        roleTitle: input.roleTitle,
        requiredSkills: input.requiredSkills,
        preferredSkills: [],
        requiredQualifications: [],
        startsAt,
        endsAt,
        timezone: tz,
        requiredHeadcount: 1,
        breaks: [],
        status: "draft",
        revision: 1,
        createdBy: ctx.user.id,
        createdAt: now(),
        updatedAt: now(),
      };
      option = internalOptions(state, probe).find((o) => o.employeeId === employee!.id);
      const fatal = option?.codes.some((c) =>
        ["employment_dates", "not_active", "wrong_workplace", "missing_skill", "qualification_missing", "qualification_expired", "approved_leave", "conflict", "weekly_max"].includes(c),
      );
      if (fatal) {
        throw new UserFacingError(`Can't put ${employee.fullName} on this shift: ${(option && fatalPlacementReason(option)) || "not eligible"}`);
      }
      outsideAvailability =
        !option ||
        option.status === "needs_confirmation" ||
        option.status === "unavailable" ||
        option.coverage.status === "unavailable" ||
        option.coverage.status === "needs_confirmation" ||
        option.coverage.status === "partly_covers";
    }

    const shiftMinutes = Math.round((new Date(endsAt).getTime() - new Date(startsAt).getTime()) / 60_000);
    const { confirmationOnDate } = await import("@/lib/workforce/pay-rate");
    const applied = employee ? confirmationOnDate(employee.instrumentConfirmation, employee.classificationChanges, input.date) : null;
    const breakPlan = planAwardBreaks({
      shiftMinutes,
      assigned: Boolean(employee),
      confirmation: applied?.confirmation ?? null,
      onDate: input.date,
      ...workplaceBreakContext(ctx.org, workplaceId),
    });
    if (!breakPlan.complete) {
      throw new UserFacingError(breakPlan.exception ?? "A required break could not be placed on this shift.");
    }
    const shift: ShiftDemand = {
      id: newId("shf"),
      orgId: ctx.org.id,
      workplaceId,
      workplaceLabel: placeLabel,
      roleTitle: input.roleTitle,
      requiredSkills: input.requiredSkills,
      preferredSkills: [],
      requiredQualifications: [],
      startsAt,
      endsAt,
      timezone: tz,
      // A named person fills the shift. Headcount above 1 is what leaves an unfilled row.
      requiredHeadcount: input.employeeId ? 1 : Math.max(1, input.requiredHeadcount),
      breaks: breakPlan.breaks.map((b) => ({
        startsAt: new Date(new Date(startsAt).getTime() + b.startOffsetMinutes * 60_000).toISOString(),
        endsAt: new Date(new Date(startsAt).getTime() + (b.startOffsetMinutes + b.durationMinutes) * 60_000).toISOString(),
        paid: b.paid,
        kind: b.kind,
      })),
      breakPlanNote: breakPlan.basis,
      status: "draft",
      revision: 1,
      createdBy: ctx.user.id,
      createdAt: now(),
      updatedAt: now(),
    };

    let assignmentId: string | undefined;
    state.shiftDemands!.unshift(shift);
    if (employee) {
      const interval =
        option?.coverage.coveredIntervals[0] && option.coverage.status === "fully_covers"
          ? option.coverage.coveredIntervals[0]
          : { startsAt: shift.startsAt, endsAt: shift.endsAt };
      assignmentId = newId("asn");
      state.shiftAssignments!.unshift({
        id: assignmentId,
        orgId: ctx.org.id,
        shiftId: shift.id,
        employeeId: employee.id,
        startsAt: interval.startsAt,
        endsAt: interval.endsAt,
        status: "proposed",
        version: 1,
        plannedBreaks: shift.breaks.map((b) => ({ ...b })),
        breakPlanNote: shift.breakPlanNote,
        createdAt: now(),
        updatedAt: now(),
      });
      workforceAudit(
        ctx.org.id,
        ctx.user.id,
        outsideAvailability ? "roster.cover_proposed_outside_availability" : "roster.cover_proposed",
        shift.id,
        `${employee.fullName} ${interval.startsAt}–${interval.endsAt}`,
      );
      notifyEmployee(employee, {
        kind: "shift",
        title: outsideAvailability
          ? `Please confirm a proposed shift (outside your availability)`
          : `Shift proposed: ${shift.roleTitle}`,
        body: outsideAvailability
          ? `${shift.workplaceLabel} · ${shift.roleTitle}. This time is outside your submitted availability — accept or decline.`
          : `${shift.workplaceLabel} · Review and respond. Accepting does not confirm the shift.`,
        href: employeeScheduleHref({ employment: employee.id, shiftId: shift.id }),
        section: "my_job",
        actionRequired: true,
      });
    }
    workforceAudit(ctx.org.id, ctx.user.id, "roster.shift_created", shift.id, `${shift.roleTitle} ${shift.startsAt}`);

    commit();
    revalidatePath("/employer/roster");
    revalidatePath("/candidate/employee");
    return { shiftId: shift.id, assignmentId, outsideAvailability };
  });
}

/** Permanently remove a shift and its live assignments (with confirmation on the client). */
export async function deleteShift(shiftId: string): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const ctx = await requireEmployer("roster:edit");
    const state = wf();
    const shift = findShift(ctx.org.id, shiftId);
    if (!shift) throw new UserFacingError("Shift not found.");
    const live = (state.shiftAssignments ?? []).filter(
      (a) => a.shiftId === shiftId && a.status !== "declined" && a.status !== "withdrawn",
    );
    for (const a of live) {
      a.status = "withdrawn";
      a.version++;
      a.updatedAt = now();
      const emp = findEmployee(ctx.org.id, a.employeeId);
      if (emp) {
        notifyEmployee(emp, {
          kind: "shift",
          title: `Shift removed: ${shift.roleTitle}`,
          body: `${shift.workplaceLabel} · This shift was deleted from the schedule.`,
          href: employeeScheduleHref({ employment: emp.id }),
          section: "my_job",
        });
      }
    }
    state.shiftDemands = (state.shiftDemands ?? []).filter((s) => s.id !== shiftId);
    workforceAudit(ctx.org.id, ctx.user.id, "roster.shift_deleted", shiftId, shift.roleTitle);
    commit();
    revalidatePath("/employer/roster");
    revalidatePath("/candidate/employee");
  });
}

/** Edit an existing shift demand (times, role, headcount, workplace). Bumps revision. */
export async function updateShift(input: {
  shiftId: string;
  expectedRevision: number;
  workplaceId: string;
  workplaceLabel: string;
  roleTitle: string;
  date: string;
  startMinutes: number;
  endMinutes: number;
  requiredHeadcount: number;
}): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const ctx = await requireEmployer("roster:edit");
    const shift = findShift(ctx.org.id, input.shiftId);
    if (!shift) throw new UserFacingError("Shift not found.");
    if (shift.revision !== input.expectedRevision) throw new UserFacingError("This shift changed. Refresh and try again.");
    if (shift.status === "cancelled") throw new UserFacingError("Cancelled shifts can't be edited.");
    const { zonedTimeToUtc } = await import("@/lib/workforce/intervals");
    const tz = shift.timezone || ctx.org.settings.timezone || "Australia/Sydney";
    const startsAt = zonedTimeToUtc(input.date, input.startMinutes, tz).toISOString();
    const endsAt = zonedTimeToUtc(input.date, input.endMinutes, tz).toISOString();
    if (new Date(endsAt) <= new Date(startsAt)) throw new UserFacingError("Shift end must be after start.");
    const assigneesNow = (wf().shiftAssignments ?? []).filter((a) => a.shiftId === shift.id && a.status !== "declined" && a.status !== "withdrawn");
    for (const a of assigneesNow) {
      const emp = findEmployee(ctx.org.id, a.employeeId);
      if (!emp) continue;
      const unavailable = unavailabilityConflict({
        employeeName: emp.fullName,
        availability: emp.availability,
        startsAt,
        endsAt,
        timeZone: tz,
      });
      if (unavailable) throw new UserFacingError(unavailable);
      const blocked = fatalPlacementReason(internalOption(emp, { ...shift, startsAt, endsAt }, wf().shiftAssignments ?? []));
      if (blocked) throw new UserFacingError(`${emp.fullName.split(/\s+/)[0] || emp.fullName}: ${blocked}`);
    }
    const { confirmationOnDate } = await import("@/lib/workforce/pay-rate");
    const { assignmentInsideDemand, shiftedAssignmentWindow } = await import("@/lib/workforce/shift-move");
    const previousShift = { startsAt: shift.startsAt, endsAt: shift.endsAt };
    const nextShift = { startsAt, endsAt };
    const planned = assigneesNow.map((assignment) => {
      const emp = findEmployee(ctx.org.id, assignment.employeeId);
      const window = shiftedAssignmentWindow(assignment, previousShift, nextShift);
      const minutes = Math.max(0, Math.round((new Date(window.endsAt).getTime() - new Date(window.startsAt).getTime()) / 60_000));
      const applied = emp ? confirmationOnDate(emp.instrumentConfirmation, emp.classificationChanges, input.date) : null;
      const plan = planAwardBreaks({
        shiftMinutes: minutes,
        assigned: Boolean(emp),
        confirmation: applied?.confirmation ?? null,
        onDate: input.date,
        ...workplaceBreakContext(ctx.org, input.workplaceId || shift.workplaceId),
      });
      if (!assignmentInsideDemand(window, nextShift)) {
        const name = emp?.fullName.split(/\s+/)[0] || emp?.fullName || "Someone";
        throw new UserFacingError(
          `${name}'s times would fall outside the shorter shift. Change or remove that assignment before saving.`,
        );
      }
      return { assignment, plan, window };
    });
    const openPlan = planned.length
      ? null
      : planAwardBreaks({
          shiftMinutes: Math.round((new Date(endsAt).getTime() - new Date(startsAt).getTime()) / 60_000),
          assigned: false,
          onDate: input.date,
          ...workplaceBreakContext(ctx.org, input.workplaceId || shift.workplaceId),
        });
    const incomplete = [...planned.map((row) => row.plan), ...(openPlan ? [openPlan] : [])].find((plan) => !plan.complete);
    if (incomplete) throw new UserFacingError(incomplete.exception ?? "A required break could not be placed on this shift.");
    shift.workplaceId = input.workplaceId || shift.workplaceId;
    shift.workplaceLabel = input.workplaceLabel || shift.workplaceLabel;
    shift.roleTitle = input.roleTitle.trim() || shift.roleTitle;
    shift.startsAt = startsAt;
    shift.endsAt = endsAt;
    shift.requiredHeadcount = Math.max(1, input.requiredHeadcount);
    const materialise = (startIso: string, plan: ReturnType<typeof planAwardBreaks>) =>
      plan.breaks.map((b) => ({
        startsAt: new Date(new Date(startIso).getTime() + b.startOffsetMinutes * 60_000).toISOString(),
        endsAt: new Date(new Date(startIso).getTime() + (b.startOffsetMinutes + b.durationMinutes) * 60_000).toISOString(),
        paid: b.paid,
        kind: b.kind,
      }));
    for (const row of planned) {
      row.assignment.startsAt = row.window.startsAt;
      row.assignment.endsAt = row.window.endsAt;
      row.assignment.plannedBreaks = materialise(row.window.startsAt, row.plan);
      row.assignment.breakPlanNote = row.plan.basis;
      row.assignment.version += 1;
      row.assignment.updatedAt = now();
    }
    const first = planned[0]?.plan ?? openPlan;
    const shared = Boolean(first) && planned.every((row) => row.plan.basis === first!.basis && row.plan.paidMinutes === first!.paidMinutes && row.plan.unpaidMinutes === first!.unpaidMinutes);
    if (planned.length && !shared) {
      shift.breaks = [];
      shift.breakPlanNote = "Each person has their own break plan on this shift.";
    } else if (first) {
      shift.breaks = materialise(startsAt, first);
      shift.breakPlanNote = first.basis;
    }
    shift.revision++;
    shift.updatedAt = now();
    workforceAudit(ctx.org.id, ctx.user.id, "roster.shift_updated", shift.id, `revision ${shift.revision}`);
    const assignees = (wf().shiftAssignments ?? []).filter((a) => a.shiftId === shift.id && a.status !== "declined" && a.status !== "withdrawn");
    for (const a of assignees) {
      const emp = findEmployee(ctx.org.id, a.employeeId);
      if (!emp) continue;
      notifyEmployee(emp, {
        kind: "shift",
        title: `Shift updated: ${shift.roleTitle}`,
        body: `${shift.workplaceLabel} · times or details changed`,
        href: employeeScheduleHref({ employment: emp.id, shiftId: shift.id, assignmentId: a.id }),
        section: "my_job",
      });
    }
    commit();
    revalidatePath("/employer/roster");
    revalidatePath("/candidate/employee");
  });
}

export async function setShiftStatus(shiftId: string, status: "published" | "cancelled"): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const ctx = await requireEmployer(status === "published" ? "roster:publish" : "roster:edit");
    const shift = findShift(ctx.org.id, shiftId);
    if (!shift) throw new UserFacingError("Shift not found.");
    shift.status = status;
    shift.revision++;
    shift.updatedAt = now();
    const sourceKey = rosterPublishSourceKey(shift.id, shift.revision);
    await recordWorkplaceAudit({
      orgId: ctx.org.id,
      actorId: ctx.user.id,
      action: `roster.shift_${status}`,
      targetType: "workforce",
      targetId: shift.id,
      detail: `revision ${shift.revision}`,
      idempotencyKey: `audit:roster.shift_${status}:${shift.id}@r${shift.revision}`,
    });
    const state = wf();
    if (status === "published") {
      queueGapAlerts(state, ctx.org.id, { assignmentStatuses: ["proposed", "accepted", "confirmed"] });
    }
    if (status === "cancelled") {
      voidRosterTimesheetsForShift(state, ctx.org.id, shiftId, ctx.user.id, "Shift cancelled on roster — payroll hours voided");
    }
    const week = weekMondayParam(shift.startsAt, shift.timezone);
    const assignees = (state.shiftAssignments ?? []).filter((a) => a.shiftId === shiftId && a.status !== "declined" && a.status !== "withdrawn");
    for (const a of assignees) {
      const emp = findEmployee(ctx.org.id, a.employeeId);
      if (!emp) continue;
      await emitEmployeeNotification(emp, {
        kind: status === "cancelled" ? "shift" : "roster",
        title: status === "cancelled" ? `Shift cancelled: ${shift.roleTitle}` : `Shift published: ${shift.roleTitle}`,
        body: `${shift.workplaceLabel} · ${shift.startsAt.slice(0, 16).replace("T", " ")}`,
        href: employeeScheduleHref({ employment: emp.id, shiftId: shift.id, assignmentId: a.id, week }),
        section: "my_job",
        sourceKey,
        idempotencyKey: recipientIdempotencyKey(`roster.shift_${status}:${shift.id}@r${shift.revision}`, emp.userId ?? emp.id),
      });
    }
    commit();
    revalidatePath("/employer/roster");
    revalidatePath("/employer/payroll/timesheets");
    revalidatePath("/candidate/employee");
  });
}

/**
 * Duplicate non-cancelled shifts from one week onto the following week as drafts.
 * Assignments are not copied — cover stays explicit.
 */
export async function copyRosterWeek(fromWeekMonday: string): Promise<ActionResult<{ created: number; nextWeekMonday: string }>> {
  return run(async () => {
    const ctx = await requireEmployer("roster:edit");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fromWeekMonday)) throw new UserFacingError("Invalid week.");
    const nextWeekMonday = addDaysToDate(fromWeekMonday, 7);
    const weekEnd = addDaysToDate(fromWeekMonday, 6);
    const state = wf();
    const tz = ctx.org.settings.timezone || "Australia/Sydney";
    let created = 0;
    for (const shift of state.shiftDemands ?? []) {
      if (shift.orgId !== ctx.org.id || shift.status === "cancelled") continue;
      const day = zonedParts(shift.startsAt, shift.timezone || tz).date;
      if (day < fromWeekMonday || day > weekEnd) continue;
      const startZ = zonedParts(shift.startsAt, shift.timezone || tz);
      const endZ = zonedParts(shift.endsAt, shift.timezone || tz);
      const targetDate = addDaysToDate(day, 7);
      const endDate = startZ.date === endZ.date ? targetDate : addDaysToDate(endZ.date, 7);
      const startsAt = zonedTimeToUtc(targetDate, startZ.minutes, shift.timezone || tz).toISOString();
      const endsAt = zonedTimeToUtc(endDate, endZ.minutes, shift.timezone || tz).toISOString();
      if (new Date(endsAt) <= new Date(startsAt)) continue;
      const copy: ShiftDemand = {
        id: newId("shf"),
        orgId: ctx.org.id,
        workplaceId: shift.workplaceId,
        workplaceLabel: shift.workplaceLabel,
        roleTitle: shift.roleTitle,
        requiredSkills: [...shift.requiredSkills],
        preferredSkills: [...shift.preferredSkills],
        requiredQualifications: [...shift.requiredQualifications],
        startsAt,
        endsAt,
        timezone: shift.timezone || tz,
        requiredHeadcount: shift.requiredHeadcount,
        breaks: [],
        breakPlanNote: "Copied as an unassigned draft. Breaks are planned again when someone is assigned. The previous person's plan was not copied.",
        status: "draft",
        revision: 1,
        createdBy: ctx.user.id,
        createdAt: now(),
        updatedAt: now(),
      };
      const openPlan = await personBreakPlan(ctx.org, copy.workplaceId, undefined, startsAt, endsAt, copy.timezone);
      if (openPlan.plannedBreaks.length) {
        copy.breaks = openPlan.plannedBreaks;
        copy.breakPlanNote = openPlan.breakPlanNote;
      }
      state.shiftDemands!.unshift(copy);
      created++;
    }
    if (created === 0) throw new UserFacingError("No shifts to copy in this week.");
    workforceAudit(ctx.org.id, ctx.user.id, "roster.week_copied", nextWeekMonday, `${created} draft shifts from ${fromWeekMonday}`);
    commit();
    revalidatePath("/employer/roster");
    return { created, nextWeekMonday };
  });
}

/** Preview a draft roster for a date window. Persists nothing. */
export async function previewRosterDraft(fromDate: string, toDate: string) {
  return run(async () => {
    const ctx = await requireEmployer("roster:view");
    const state = wf();
    const demands = (state.shiftDemands ?? []).filter((d) => d.orgId === ctx.org.id && d.startsAt.slice(0, 10) >= fromDate && d.startsAt.slice(0, 10) <= toDate);
    const employees = (state.employees ?? []).filter((e) => e.orgId === ctx.org.id);
    return buildRosterDraft({ demands, employees, assignments: state.shiftAssignments ?? [] });
  });
}

/** Apply a draft roster as PROPOSALS (idempotent). Confirmation stays a separate step per assignment. */
export async function applyRosterDraft(fromDate: string, toDate: string): Promise<ActionResult<{ proposed: number; uncoveredShifts: number }>> {
  return run(async () => {
    const ctx = await requireEmployer("roster:edit");
    const state = wf();
    const demands = (state.shiftDemands ?? []).filter((d) => d.orgId === ctx.org.id && d.startsAt.slice(0, 10) >= fromDate && d.startsAt.slice(0, 10) <= toDate);
    const employees = (state.employees ?? []).filter((e) => e.orgId === ctx.org.id);
    const result = buildRosterDraft({ demands, employees, assignments: state.shiftAssignments ?? [] });
    let proposed = 0;
    const notified = new Set<string>();
    for (const p of result.proposals) {
      const exists = (state.shiftAssignments ?? []).some((a) => a.shiftId === p.shiftId && a.employeeId === p.employeeId && a.status !== "declined" && a.status !== "withdrawn");
      if (exists) continue;
      const demand = demands.find((d) => d.id === p.shiftId);
      const draftBreaks = demand
        ? await personBreakPlan(ctx.org, demand.workplaceId, findEmployee(ctx.org.id, p.employeeId), p.startsAt, p.endsAt, demand.timezone || ctx.org.settings.timezone || "Australia/Sydney")
        : {};
      state.shiftAssignments!.unshift({
        id: newId("asn"),
        orgId: ctx.org.id,
        shiftId: p.shiftId,
        employeeId: p.employeeId,
        startsAt: p.startsAt,
        endsAt: p.endsAt,
        status: "proposed",
        version: 1,
        ...draftBreaks,
        createdAt: now(),
        updatedAt: now(),
      });
      proposed++;
      if (!notified.has(p.employeeId)) {
        notified.add(p.employeeId);
        const emp = findEmployee(ctx.org.id, p.employeeId);
        if (emp) {
          notifyEmployee(emp, {
            kind: "roster",
            title: "New shift proposed on your roster",
            body: `${ctx.org.name} added shift proposals for ${fromDate} – ${toDate}. Accepting does not confirm — your employer confirms next.`,
            href: employeeScheduleHref({ employment: emp.id, shiftId: p.shiftId, week: fromDate }),
            section: "my_job",
          });
        }
      }
    }
    workforceAudit(ctx.org.id, ctx.user.id, "roster.draft_applied", `${fromDate}..${toDate}`, `${proposed} proposals, ${result.uncovered.length} shifts still uncovered`);
    queueGapAlerts(state, ctx.org.id);
    commit();
    revalidatePath("/employer/roster");
    revalidatePath("/candidate/employee");
    return { proposed, uncoveredShifts: result.uncovered.length };
  });
}

/**
 * Propose internal cover. Only the employee's ACTUAL covered interval is
 * proposed; unknown/unverified eligibility can never be proposed as confirmed
 * coverage. The proposal counts for nothing until the employee accepts AND a
 * manager confirms (confirmAssignment).
 */
export async function assignInternal(
  shiftId: string,
  employeeId: string,
  expectedShiftRevision?: number,
  /** Allow proposing even when availability is unknown/outside — worker must confirm. */
  allowOutsideAvailability = false,
): Promise<ActionResult<{ outsideAvailability?: boolean; assignmentId?: string }>> {
  return run(async () => {
    const ctx = await requireEmployer("roster:edit");
    const state = wf();
    const shift = findShift(ctx.org.id, shiftId);
    const employee = findEmployee(ctx.org.id, employeeId);
    if (!shift || !employee) throw new UserFacingError("Shift or employee not found in this organisation.");
    if (expectedShiftRevision !== undefined && shift.revision !== expectedShiftRevision) throw new UserFacingError("This shift changed while you were reviewing it. Reload before proposing.");
    const option = internalOptions(state, shift).find((o) => o.employeeId === employeeId);
    const fatal = option?.codes.some((c) =>
      ["employment_dates", "not_active", "wrong_workplace", "missing_skill", "qualification_missing", "qualification_expired", "approved_leave", "conflict", "weekly_max"].includes(c),
    );
    if (fatal) {
      throw new UserFacingError(
        `Cannot propose cover (${option?.status.replaceAll("_", " ") ?? "unknown"}): ${option?.reasons.join("; ") || "not eligible"}.`,
      );
    }
    const outsideAvailability =
      !option ||
      option.status === "unavailable" ||
      option.status === "unverified" ||
      option.status === "needs_confirmation" ||
      !option.coverage.coveredIntervals.length;
    if (outsideAvailability && !allowOutsideAvailability) {
      throw new UserFacingError(
        `Cannot propose cover yet (${option?.status.replaceAll("_", " ") ?? "unknown"}): ${option?.reasons.join("; ") || "eligibility is not confirmed"}. Unknown availability never counts as coverage. You can still propose and ask the worker to confirm.`,
      );
    }
    if ((state.shiftAssignments ?? []).some((a) => a.shiftId === shiftId && a.employeeId === employeeId && a.status !== "declined" && a.status !== "withdrawn"))
      throw new UserFacingError("A live proposal or assignment already exists for this person and shift.");
    const gaps = shiftGaps(state, ctx.org.id).find((g) => g.shift.id === shiftId)?.gaps ?? [];
    if (!gaps.length) throw new UserFacingError("This shift is already fully covered by confirmed assignments.");
    const interval =
      option?.coverage.coveredIntervals[0] && !outsideAvailability
        ? option.coverage.coveredIntervals[0]
        : { startsAt: shift.startsAt, endsAt: shift.endsAt };
    const coverBreaks = await personBreakPlan(ctx.org, shift.workplaceId, findEmployee(ctx.org.id, employeeId), interval.startsAt, interval.endsAt, shift.timezone || ctx.org.settings.timezone || "Australia/Sydney");
    const assignmentId = newId("asn");
    state.shiftAssignments!.unshift({
      id: assignmentId,
      orgId: ctx.org.id,
      shiftId,
      employeeId,
      startsAt: interval.startsAt,
      endsAt: interval.endsAt,
      status: "proposed",
      version: 1,
      ...coverBreaks,
      createdAt: now(),
      updatedAt: now(),
    });
    workforceAudit(
      ctx.org.id,
      ctx.user.id,
      outsideAvailability ? "roster.cover_proposed_outside_availability" : "roster.cover_proposed",
      shift.id,
      `${employee.fullName} (${option?.status ?? "outside"}) ${interval.startsAt}–${interval.endsAt}`,
    );
    notifyEmployee(employee, {
      kind: "shift",
      title: outsideAvailability
        ? `Please confirm a proposed shift (outside your availability)`
        : `Shift proposed: ${shift.roleTitle}`,
      body: outsideAvailability
        ? `${shift.workplaceLabel} · ${shift.roleTitle}. This time is outside your submitted availability — accept or decline.`
        : `${shift.workplaceLabel} · Review and respond. Accepting does not confirm the shift.`,
      href: employeeScheduleHref({ employment: employee.id, shiftId: shift.id }),
      section: "my_job",
      actionRequired: true,
    });
    commit();
    revalidatePath("/employer/roster");
    revalidatePath("/candidate/employee");
    return { outsideAvailability, assignmentId };
  });
}

/** Employee accepts or declines their own proposed shift. */
export async function respondAssignment(assignmentId: string, accept: boolean): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    // Employee authorisation comes from the EMPLOYMENT record, not an
    // applicant/candidate record. Imported employees with no candidate
    // profile can use the work portal; application identity stays separate.
    const session = await getSessionUser();
    if (!session) throw new UserFacingError("Sign in required.");
    const state = wf();
    const a = state.shiftAssignments!.find((x) => x.id === assignmentId);
    if (!a) throw new UserFacingError("Shift proposal not found.");
    const employee = state.employees!.find((e) => e.id === a.employeeId);
    const candidateId = session.user.candidateId;
    if (!employee || (employee.userId !== session.user.id && (!candidateId || employee.candidateId !== candidateId))) throw new UserFacingError("This proposal is not yours.");
    if (a.status !== "proposed") throw new UserFacingError("This proposal can no longer be changed.");
    a.status = accept ? "accepted" : "declined";
    a.version++;
    a.updatedAt = now();
    workforceAudit(a.orgId, session.user.id, accept ? "roster.cover_accepted" : "roster.cover_declined", a.id, `${a.startsAt}–${a.endsAt}`);
    const shift = state.shiftDemands?.find((s) => s.id === a.shiftId);
    notifyOrgMembers(
      a.orgId,
      {
        kind: "shift",
        section: "workplace",
        title: accept ? `${employee.fullName} accepted a shift proposal` : `${employee.fullName} declined a shift proposal`,
        body: `${shift?.roleTitle ?? "Shift"} · ${a.startsAt.slice(0, 16).replace("T", " ")}`,
        href: employerScheduleHref({ shiftId: a.shiftId, assignmentId: a.id, week: weekMondayParam(a.startsAt) }),
        actionRequired: accept,
      },
      { exceptUserId: session.user.id },
    );
    commit();
    revalidatePath("/candidate/employee");
    revalidatePath("/employer/roster");
  });
}

/** Server access for applicant-side offer and contract steps (live). Callers check the application is the applicant's own. */
async function applicantServerRepos(): Promise<{ repo: ReturnType<typeof getWorkforceRepo>; hiring: ReturnType<typeof getHiringRepo> }> {
  if (dataMode() === "demo") return { repo: getWorkforceRepo(), hiring: getHiringRepo() };
  const [{ createSupabaseWorkforceRepo }, { createSupabaseHiringRepo }] = await Promise.all([import("@/server/db/supabase-workforce-repo"), import("@/server/db/supabase-hiring-repo")]);
  return { repo: createSupabaseWorkforceRepo({ useServiceRole: true }), hiring: createSupabaseHiringRepo({ useServiceRole: true }) };
}

/**
 * Manager confirmation. Revalidates eligibility, status, revision and
 * remaining demand at confirmation time; persists only the accepted interval.
 */
export async function confirmAssignment(assignmentId: string, expectedVersion: number): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const ctx = await requireEmployer("roster:edit");
    const state = wf();
    const a = state.shiftAssignments!.find((x) => x.id === assignmentId && x.orgId === ctx.org.id);
    if (!a) throw new UserFacingError("Assignment not found in this organisation.");
    if (a.version !== expectedVersion) throw new UserFacingError("This proposal changed since you reviewed it. Reload before confirming.");
    if (a.status !== "accepted") throw new UserFacingError("The employee has not accepted this proposal, so it cannot be confirmed.");
    const shift = findShift(ctx.org.id, a.shiftId);
    const employee = findEmployee(ctx.org.id, a.employeeId);
    if (!shift || !employee) throw new UserFacingError("Shift or employee not found.");
    const option = internalOptions(state, shift).find((o) => o.employeeId === employee.id);
    const fatal = option?.codes.some((c) =>
      ["employment_dates", "not_active", "wrong_workplace", "missing_skill", "qualification_missing", "qualification_expired", "approved_leave", "conflict", "weekly_max"].includes(c),
    );
    if (fatal) {
      throw new UserFacingError(`This can no longer be confirmed (${option?.status.replaceAll("_", " ") ?? "unknown"}): ${option?.reasons.join("; ") ?? ""}`);
    }
    // Employee acceptance is the confirmation for outside-availability proposals.
    const gaps = shiftGaps(state, ctx.org.id).find((g) => g.shift.id === shift.id)?.gaps ?? [];
    if (!gaps.some((g) => g.startsAt < a.endsAt && a.startsAt < g.endsAt)) throw new UserFacingError("This shift no longer needs this cover — it is already filled by confirmed assignments.");
    a.status = "confirmed";
    a.version++;
    a.updatedAt = now();
    shift.revision++;
    shift.updatedAt = now();
    workforceAudit(ctx.org.id, ctx.user.id, "roster.cover_confirmed", shift.id, `${employee.fullName} ${a.startsAt}–${a.endsAt}`);
    // Prefill a timesheet from the confirmed roster (draft or submitted — never auto-approved pay).
    const ts = syncTimesheetFromConfirmedAssignment(state, a, shift, ctx.user.id);
    queueGapAlerts(state, ctx.org.id);
    notifyEmployee(employee, {
      kind: "payroll",
      title: ts ? "Hours prefilled from your roster" : "Roster confirmed (timesheet already locked)",
      body: ts
        ? `${shift.roleTitle} · ${a.startsAt.slice(0, 16).replace("T", " ")} – hours are on your timesheet (${ts.status === "draft" ? "draft until the shift ends" : "awaiting manager approval"}).`
        : `${shift.roleTitle} was confirmed, but those hours are already in a pay run and were left unchanged.`,
      href: employeeTimesheetsHref({ employment: employee.id, timesheetId: ts?.id, week: weekMondayParam(a.startsAt) }),
      section: "my_job",
    });
    commit();
    revalidatePath("/employer/roster");
    revalidatePath("/employer/payroll/timesheets");
    revalidatePath("/employer/payroll/pay-runs");
    revalidatePath("/candidate/employee");
  });
}

// ---------------------------------------------------------------- requests
export async function createRecruitmentRequest(shiftId: string, justification: string): Promise<ActionResult<{ requestId: string }>> {
  return run(async () => {
    const ctx = await requireEmployer("requests:submit");
    const state = wf();
    const shift = findShift(ctx.org.id, shiftId);
    if (!shift) throw new UserFacingError("Shift not found.");
    const gap = shiftGaps(state, ctx.org.id).find((g) => g.shift.id === shiftId);
    // Capture ALL current gap intervals, not just the first segment. Headcount
    // is the peak simultaneous shortfall; the intervals carry the detail.
    const allGaps = gap?.gaps ?? [];
    if (!allGaps.length) throw new UserFacingError("This shift is already covered by confirmed assignments — no recruitment request is needed.");
    const missing = Math.max(...allGaps.map((g) => g.missing));
    const options = internalOptions(state, shift);
    const idempotencyKey = `req_${shift.id}_r${shift.revision}`;
    const existing = state.recruitmentRequests!.find((r) => r.orgId === ctx.org.id && r.idempotencyKey === idempotencyKey && r.status !== "cancelled" && r.status !== "rejected");
    if (existing) return { requestId: existing.id };
    const req: RecruitmentRequest = {
      id: newId("rrq"),
      orgId: ctx.org.id,
      gapShiftIds: [shift.id],
      workplaceId: shift.workplaceId,
      workplaceLabel: shift.workplaceLabel,
      roleTitle: shift.roleTitle,
      startsAt: shift.startsAt,
      endsAt: shift.endsAt,
      timezone: shift.timezone,
      requiredHeadcount: missing,
      gapIntervals: allGaps,
      employmentTypes: ["part_time", "casual"],
      intendedStartDate: shift.startsAt.slice(0, 10),
      internalReviewSummary: options.map((o) => `${o.name}: ${o.status}`).join("; ") || "No internal employees reviewed",
      justification: justification || "Internal cover insufficient for the remaining gap.",
      status: "submitted",
      submittedBy: ctx.user.id,
      idempotencyKey,
      revisions: [{ at: now(), by: ctx.user.id, note: "Submitted" }],
      version: 1,
      createdAt: now(),
      updatedAt: now(),
    };
    state.recruitmentRequests!.unshift(req);
    workforceAudit(ctx.org.id, ctx.user.id, "request.submitted", req.id, `${req.roleTitle} ×${req.requiredHeadcount}`);
    outbox(ctx.org.id, "request.submitted", `Recruitment request for ${req.roleTitle} needs approval. Email delivery is not configured.`);
    commit();
    revalidatePath("/employer/requests");
    return { requestId: req.id };
  });
}

export async function decideRecruitmentRequest(requestId: string, approve: boolean, sameApproverException = false): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const ctx = await requireEmployer("requests:approve");
    const state = wf();
    const req = state.recruitmentRequests!.find((r) => r.id === requestId && r.orgId === ctx.org.id);
    if (!req) throw new UserFacingError("Request not found.");
    if (req.status !== "submitted") throw new UserFacingError("Only a submitted request can be decided.");
    if (approve && req.submittedBy === ctx.user.id && !(ctx.access.isOwner && sameApproverException)) {
      throw new UserFacingError("A different approver must approve this request. Account owners may use the audited owner exception.");
    }
    // Recheck live need before approval.
    if (approve) {
      const stillNeeded = req.gapShiftIds.some((id) => (shiftGaps(state, ctx.org.id).find((g) => g.shift.id === id)?.gaps.length ?? 0) > 0);
      if (!stillNeeded) throw new UserFacingError("This gap is now covered internally. Close the request instead of approving it.");
    }
    req.status = approve ? "approved" : "rejected";
    req.approvedBy = ctx.user.id;
    if (approve && req.submittedBy === ctx.user.id) req.sameApproverException = true;
    req.revisions.push({ at: now(), by: ctx.user.id, note: approve ? (req.sameApproverException ? "Approved (owner exception)" : "Approved") : "Rejected" });
    req.version++;
    req.updatedAt = now();
    workforceAudit(ctx.org.id, ctx.user.id, approve ? "request.approved" : "request.rejected", req.id, req.sameApproverException ? "owner exception used" : "");
    commit();
    revalidatePath("/employer/requests");
  });
}

export async function convertRequestToJob(requestId: string): Promise<ActionResult<{ jobId: string }>> {
  return run(async () => {
    const ctx = await requireEmployer("jobs:create");
    const state = wf();
    const req = state.recruitmentRequests!.find((r) => r.id === requestId && r.orgId === ctx.org.id);
    if (!req) throw new UserFacingError("Request not found.");
    if (req.jobId) return { jobId: req.jobId }; // retry-safe: never create a second job
    if (req.status !== "approved" && req.status !== "recruiting") throw new UserFacingError("Approve the request before creating a job.");
    // Recheck the need is still live before creating anything.
    const stillNeeded = req.gapShiftIds.some((id) => (shiftGaps(state, ctx.org.id).find((g) => g.shift.id === id)?.gaps.length ?? 0) > 0);
    if (!stillNeeded) throw new UserFacingError("This gap is now covered by confirmed assignments. Close the request instead of creating a job.");
    // Locality is resolved from the verified workplace against the AU locality
    // list — never guessed from the label. No match = honest error, not a city.
    const { searchLocalities, localityLabel } = await import("@/lib/geo/au-localities");
    const match = searchLocalities(req.workplaceLabel)[0];
    if (!match) throw new UserFacingError(`Could not resolve “${req.workplaceLabel}” to an Australian suburb/postcode. Fix the workplace location before creating a job.`);
    const details = {
      ...emptyJobDetails(),
      title: req.roleTitle,
      industry: state.jobs.find((j) => j.orgId === ctx.org.id)?.industry ?? "Retail",
      employmentTypes: req.employmentTypes,
      positions: req.requiredHeadcount,
      description: `Cover needed at ${req.workplaceLabel} from ${req.startsAt.slice(0, 10)}. Created from an approved roster recruitment request.`,
      locationLabel: localityLabel(match),
      city: match.suburb,
      startDate: req.intendedStartDate,
    };
    const res = await createJob(details, [], true);
    // A fallback draft is NOT active recruiting: it stays unpublished until an
    // explicit authorised publish, and the request records that plainly.
    const fallback = res.ok ? res : await createJob(details, [], false);
    if (!fallback.ok) throw new UserFacingError(fallback.error);
    req.jobId = fallback.data!.jobId;
    const job = state.jobs.find((j) => j.id === req.jobId);
    req.status = job?.status === "draft" ? "approved" : "recruiting";
    if (job?.status === "draft")
      req.revisions.push({ at: now(), by: ctx.user.id, note: "Draft job created (unpublished). Publishing is a separate authorised step — this is not active recruiting yet." });
    req.version++;
    req.updatedAt = now();
    workforceAudit(ctx.org.id, ctx.user.id, "request.converted_to_job", req.id, `job ${req.jobId}`);
    commit();
    revalidatePath("/employer/requests");
    return { jobId: req.jobId };
  });
}

// ---------------------------------------------------------------- offers & contracts

export async function issueOffer(applicationId: string, payRateCents: number, startDate: string): Promise<ActionResult<{ offerId: string }>> {
  return run(async () => {
    const ctx = await requireEmployer("offers:issue");
    const hiring = getHiringRepo();
    const repo = getWorkforceRepo();
    const app = await hiring.getApplication(ctx.org.id, applicationId);
    if (!app) throw new UserFacingError("Application not found.");
    const job = await hiring.getJob(ctx.org.id, app.jobId);
    assertJobAccess(ctx, job ?? undefined);
    if (!job) throw new UserFacingError("Job not found.");
    const priorOffers = await repo.listOffers(ctx.org.id, { applicationId });
    const revision = Math.max(0, ...priorOffers.map((o) => o.revision)) + 1;
    const at = now();
    await repo.withdrawIssuedOffersForApplication(ctx.org.id, applicationId, at);
    for (const prior of priorOffers) {
      if (prior.status === "issued") {
        await resolveNotificationSource(offerSourceKey(prior.id, prior.revision));
      }
    }
    const jobWorkplaceIds = "workplaceIds" in job && Array.isArray((job as { workplaceIds?: string[] }).workplaceIds) ? (job as { workplaceIds: string[] }).workplaceIds : undefined;
    const offer: Offer = {
      id: newId("ofr"),
      orgId: ctx.org.id,
      applicationId,
      jobId: job.id,
      revision,
      status: "issued",
      roleTitle: job.title,
      workplaceLabel: job.location.label,
      workplaceIds: jobWorkplaceIds?.length ? jobWorkplaceIds : undefined,
      employmentTypes: job.employmentTypes,
      startDate: startDate || job.startDate?.slice(0, 10) || at.slice(0, 10),
      hoursPerWeek: job.weeklyHours?.max ?? 0,
      payArrangement: payRateCents ? "hourly" : undefined,
      payRateCents: payRateCents || undefined,
      expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
      issuedBy: ctx.user.id,
      createdAt: at,
      updatedAt: at,
    };
    await repo.insertOffer(offer);
    const candidate = await hiring.getCandidate(app.candidateId);
    if (candidate?.userId) {
      await emitNotification({
        userId: candidate.userId,
        orgId: ctx.org.id,
        kind: "status_change",
        section: "job_search",
        title: `Offer: ${job.title}`,
        body: "Review and respond to the current offer revision.",
        href: "/candidate/employee",
        actionRequired: true,
        sourceKey: offerSourceKey(offer.id, revision),
        idempotencyKey: `offer.issued:${offer.id}:r${revision}:cand`,
      });
    }
    await recordAuditEvent({
      orgId: ctx.org.id,
      actorId: ctx.user.id,
      action: "offer.issued",
      targetType: "offer",
      targetId: offer.id,
      detail: `revision ${revision}`,
      idempotencyKey: `audit:offer.issued:${offer.id}:r${revision}`,
    });
    revalidatePath(`/employer/jobs/${job.id}/applications`);
    revalidatePath(`/employer/candidates/${applicationId}`);
    return { offerId: offer.id };
  });
}

/**
 * Where a new hire works when the offer didn't say: the workplace matching the job's location,
 * or the organisation's only (or first) workplace. Live used to return none, so new hires had
 * no roster, chat or clock-in area until someone edited them.
 */
async function defaultWorkplaceIds(orgId: string, jobLocation?: string): Promise<string[]> {
  const { loadOrganisationBrief } = await import("@/server/queries/workplace");
  const places = (await loadOrganisationBrief(orgId).catch(() => null))?.workplaces ?? [];
  if (!places.length) return [];
  const words = (x: string) => new Set(x.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2));
  const want = words(jobLocation ?? "");
  const scored = places.map((p) => ({ id: p.id, score: [...words(`${p.label} ${p.location ?? ""}`)].filter((w) => want.has(w)).length }));
  const best = scored.sort((a, b) => b.score - a.score)[0]!;
  return [best.score > 0 ? best.id : places[0]!.id];
}

export async function respondOffer(offerId: string, revision: number, accept: boolean): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const { candidate } = await requireCandidate();
    // Applicants can't read offers and contracts with their own access; ownership is checked below through the application.
    const { repo, hiring } = await applicantServerRepos();
    const offer = await repo.getOfferById(offerId);
    if (!offer) throw new UserFacingError("Offer not found.");
    const app = await hiring.getApplication(offer.orgId, offer.applicationId);
    if (!app || app.candidateId !== candidate.id) throw new UserFacingError("This offer is not yours to respond to.");
    if (offer.revision !== revision) throw new UserFacingError("This offer revision has been superseded. Review the current revision.");
    if (offer.status !== "issued") throw new UserFacingError("This offer is no longer open.");
    const at = now();
    if (new Date(offer.expiresAt) < new Date()) {
      offer.status = "expired";
      offer.updatedAt = at;
      await repo.upsertOffer(offer);
      throw new UserFacingError("This offer has expired.");
    }
    offer.status = accept ? "accepted" : "declined";
    offer.respondedAt = at;
    offer.updatedAt = at;
    await repo.upsertOffer(offer);
    await resolveNotificationSource(offerSourceKey(offer.id, revision));
    await recordAuditEvent({
      orgId: offer.orgId,
      actorId: candidate.userId ?? candidate.id,
      action: accept ? "offer.accepted" : "offer.declined",
      targetType: "offer",
      targetId: offer.id,
      detail: `revision ${revision}`,
      idempotencyKey: `audit:offer.${accept ? "accepted" : "declined"}:${offer.id}:r${revision}`,
    });
    let peopleHref = `/employer/candidates/${app.id}`;
    if (accept) {
      if (app.stage !== "hired" && app.stage !== "closed") {
        moveStage(app, "hired", candidate.userId ?? candidate.id, "Accepted the offer");
        await hiring.upsertApplication(app);
      }
      const job = await hiring.getJob(offer.orgId, offer.jobId);
      const placed = await placeApplicantInPeople({
        orgId: offer.orgId,
        actorId: candidate.userId ?? candidate.id,
        applicationId: app.id,
        candidate,
        roleTitle: offer.roleTitle || job?.title || "New starter",
        employmentTypes: offer.employmentTypes.length ? offer.employmentTypes : (job?.employmentTypes ?? []),
        startDate: offer.startDate,
        workplaceIds: offer.workplaceIds?.length ? offer.workplaceIds : await defaultWorkplaceIds(offer.orgId, job?.location?.label ?? offer.workplaceLabel),
        offer,
        notify: false,
        applicationAvailability: app.facts?.availability?.value.kind === "availability" ? app.facts.availability.value.value : undefined,
      });
      peopleHref = `/employer/employees/${placed.employeeId}`;
    }
    await emitOrgMemberNotifications({
      orgId: offer.orgId,
      entry: {
        kind: "status_change",
        section: "hiring",
        title: accept ? `${candidate.fullName} accepted an offer` : `${candidate.fullName} declined an offer`,
        body: accept
          ? `${offer.roleTitle} · revision ${revision}. They're in People as a new starter (onboarding).`
          : `${offer.roleTitle} · revision ${revision}`,
        href: peopleHref,
        actionRequired: accept,
        idempotencyKey: `offer.${accept ? "accepted" : "declined"}:${offer.id}:r${revision}`,
      },
      exceptUserId: candidate.userId,
    });
    revalidatePath("/candidate/employee");
    revalidatePath(`/employer/candidates/${app.id}`);
    revalidatePath("/employer/notifications");
  });
}

export async function issueContract(offerId: string): Promise<ActionResult<{ contractId: string }>> {
  return run(async () => {
    const ctx = await requireEmployer("contracts:issue");
    const repo = getWorkforceRepo();
    const hiring = getHiringRepo();
    const offer = await repo.getOffer(ctx.org.id, offerId);
    if (!offer) throw new UserFacingError("Offer not found.");
    if (offer.status !== "accepted")
      throw new UserFacingError("The candidate must accept the current offer before a contract is issued. Superseded, withdrawn, expired or unaccepted offers cannot produce a contract.");
    const content = [
      `DRAFT CONTRACT (synthetic demo template — not legal advice, not reviewed for live use)`,
      `Employer: ${ctx.org.legalName ?? ctx.org.name}`,
      `Role: ${offer.roleTitle} at ${offer.workplaceLabel}`,
      `Employment: ${offer.employmentTypes.join(", ")} · Start: ${offer.startDate} · Hours/week: ${offer.hoursPerWeek}`,
      offer.payRateCents ? `Indicative pay: $${(offer.payRateCents / 100).toFixed(2)}/hour (synthetic)` : "Pay: as per offer discussion (synthetic demo)",
      `Offer revision: ${offer.revision}`,
    ].join("\n");
    const at = now();
    const contract: Contract = {
      id: newId("ctr"),
      orgId: ctx.org.id,
      offerId: offer.id,
      offerRevision: offer.revision,
      templateId: "synthetic_demo_v1",
      templateVersion: 1,
      templateStatus: "drafted",
      legalEntity: ctx.org.legalName ?? ctx.org.name,
      content,
      contentHash: contentHash(content),
      status: "issued",
      signatures: [],
      createdAt: at,
      updatedAt: at,
    };
    const inserted = await repo.insertContract(contract);
    const issuedContract = inserted.contract;
    await recordAuditEvent({
      orgId: ctx.org.id,
      actorId: ctx.user.id,
      action: "contract.issued",
      targetType: "contract",
      targetId: issuedContract.id,
      detail: `hash ${issuedContract.contentHash.slice(0, 12)}…`,
      idempotencyKey: `audit:contract.issued:${issuedContract.id}`,
    });
    const app = await hiring.getApplication(ctx.org.id, offer.applicationId);
    const candidate = app ? await hiring.getCandidate(app.candidateId) : null;
    if (candidate?.userId) {
      await emitNotification({
        userId: candidate.userId,
        orgId: ctx.org.id,
        kind: "employment",
        section: "my_job",
        title: `Contract ready: ${offer.roleTitle}`,
        body: "Review and sign your contract (synthetic signing; not a live e-signature provider).",
        href: employeeJobHref({ view: "employment" }),
        idempotencyKey: `contract.issued:${issuedContract.id}:cand`,
      });
    }
    revalidatePath("/candidate/employee");
    revalidatePath(`/employer/candidates/${offer.applicationId}`);
    return { contractId: issuedContract.id };
  });
}

export async function signContract(contractId: string, typedName: string, consent: boolean): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const { candidate, user } = await requireCandidate();
    // Applicants can't read offers and contracts with their own access; ownership is checked below through the application.
    const { repo, hiring } = await applicantServerRepos();
    const contract = await repo.getContractById(contractId);
    if (!contract) throw new UserFacingError("Contract not found.");
    const offer = await repo.getOfferById(contract.offerId);
    const app = offer ? await hiring.getApplication(offer.orgId, offer.applicationId) : null;
    if (!offer || !app || app.candidateId !== candidate.id) throw new UserFacingError("This contract is not yours to sign.");
    if (!consent) throw new UserFacingError("Electronic-signing consent is required.");
    if (!typedName.trim()) throw new UserFacingError("Type your full name to sign (synthetic demo signing).");
    // A signature saved before adding to the team failed (an earlier bug) left people signed but not on the team: finish that.
    const signedButNotPlaced =
      contract.status === "signed" && offer.status === "accepted" && !(await repo.listEmployees(offer.orgId)).some((e) => e.candidateId === candidate.id && e.status !== "ended");
    if (contract.status !== "issued" && !signedButNotPlaced) throw new UserFacingError("This contract version is no longer open for signing.");
    if (offer.status !== "accepted") throw new UserFacingError("The offer behind this contract is no longer accepted. Ask your employer for a fresh contract.");
    if (offer.revision !== contract.offerRevision) throw new UserFacingError("The offer has been revised since this contract was issued. Ask your employer to reissue against the current revision.");
    if (new Date(offer.expiresAt) < new Date()) throw new UserFacingError("The offer behind this contract has expired.");
    if (contentHash(contract.content) !== contract.contentHash) throw new UserFacingError("Contract content does not match its recorded hash. Signing is blocked.");
    // Add them to the team first, then record the signature, so a failure can't leave someone signed but not on the team.
    const job = await hiring.getJob(offer.orgId, offer.jobId);
    const placed = await placeApplicantInPeople({
      orgId: offer.orgId,
      actorId: user.id,
      applicationId: app.id,
      candidate,
      roleTitle: offer.roleTitle || job?.title || "New starter",
      employmentTypes: offer.employmentTypes.length ? offer.employmentTypes : (job?.employmentTypes ?? []),
      startDate: offer.startDate,
      workplaceIds: offer.workplaceIds?.length ? offer.workplaceIds : await defaultWorkplaceIds(offer.orgId, job?.location?.label ?? offer.workplaceLabel),
      offer,
      notify: false,
      applicationAvailability: app.facts?.availability?.value.kind === "availability" ? app.facts.availability.value.value : undefined,
    });
    const at = now();
    if (!signedButNotPlaced) {
      contract.signatures = [...contract.signatures, { signerName: typedName.trim(), signerRole: "employee", consent: true, signedAt: at, contentHash: contract.contentHash, synthetic: true }];
      contract.status = "signed";
      contract.updatedAt = at;
      await repo.upsertContract(contract);
      await recordAuditEvent({
        orgId: contract.orgId,
        actorId: user.id,
        action: "contract.signed_synthetic",
        targetType: "contract",
        targetId: contract.id,
        detail: `hash ${contract.contentHash.slice(0, 12)}…`,
        idempotencyKey: `audit:contract.signed_synthetic:${contract.id}`,
      });
    }
    await emitOrgMemberNotifications({
      orgId: contract.orgId,
      entry: {
        kind: "employment",
        section: "workplace",
        title: `${candidate.fullName} signed their contract`,
        body: `${offer.roleTitle} · they're in People as a new starter (onboarding)`,
        href: employerTeamHref({ employeeId: placed.employeeId }),
        actionRequired: true,
        idempotencyKey: `contract.signed_synthetic:${contract.id}`,
      },
      exceptUserId: user.id,
    });
    revalidatePath("/candidate/employee");
    revalidatePath(`/employer/candidates/${app.id}`);
    revalidatePath("/employer/employees");
  });
}

// ---------------------------------------------------------------- onboarding & activation
const TASK_DEFS = ONBOARDING_TASK_DEFS;

export async function startOnboarding(
  offerId: string,
  opts?: { overwriteConflictingTerms?: boolean; chosenWorkplaceIds?: string[] },
): Promise<
  ActionResult<{
    employeeId: string;
    conflicts?: string[];
    blockers?: string[];
    workplaceCandidates?: { id: string; label: string }[];
  }>
> {
  return run(async () => {
    const ctx = await requireEmployer();
    if (!ctx.can("employees:edit") && !ctx.can("onboarding:review") && !ctx.can("offers:issue")) {
      throw new AuthorizationError("Starting onboarding requires employee edit, onboarding review, or offer authority.");
    }
    const repo = getWorkforceRepo();
    const hiring = getHiringRepo();
    const offer = await repo.getOffer(ctx.org.id, offerId);
    if (!offer) throw new UserFacingError("Offer not found.");
    if (offer.status !== "accepted") throw new UserFacingError("The candidate must accept the current offer before onboarding starts.");
    const existing = await repo.findEmployeeBySourceOffer(ctx.org.id, offer.id);
    if (existing) return { employeeId: existing.id };
    const app = await hiring.getApplication(ctx.org.id, offer.applicationId);
    const candidate = app ? await hiring.getCandidate(app.candidateId) : null;
    const job = await hiring.getJob(ctx.org.id, offer.jobId);
    if (job) assertJobAccess(ctx, job);
    const jobWorkplaceIds = job && "workplaceIds" in job && Array.isArray((job as { workplaceIds?: string[] }).workplaceIds) ? (job as { workplaceIds?: string[] }).workplaceIds : undefined;

    const employees = await repo.listEmployees(ctx.org.id);
    const prior =
      employees.find(
        (e) =>
          e.status !== "ended" &&
          ((candidate?.id && e.candidateId === candidate.id) || (candidate?.userId && e.userId === candidate.userId) || (candidate?.email && e.email.toLowerCase() === candidate.email.toLowerCase())),
      ) ?? null;

    const preview = buildOfferHandoffPreview({
      offer,
      org: ctx.org,
      jobWorkplaceIds,
      chosenWorkplaceIds: opts?.chosenWorkplaceIds,
      prior,
    });
    if (preview.blockers.length) {
      const candidates =
        preview.workplaceResolution.status === "blocked" ? preview.workplaceResolution.candidates : [];
      if (candidates.length === 1) {
        throw new UserFacingError(
          `${preview.blockers.join(" ")} Confirm workplace “${candidates[0]!.label}” [workplace:${candidates[0]!.id}].`,
        );
      }
      if (candidates.length > 1) {
        throw new UserFacingError(
          `${preview.blockers.join(" ")} Choose one: ${candidates.map((c) => `${c.label} [workplace:${c.id}]`).join("; ")}.`,
        );
      }
      throw new UserFacingError(preview.blockers.join(" "));
    }

    const contracts = await repo.listContracts(ctx.org.id, { offerId: offer.id });
    const signedContract = contracts.find((c) => c.status === "signed");
    const at = now();

    if (prior) {
      if (preview.conflicts.length && !opts?.overwriteConflictingTerms) {
        throw new UserFacingError(`Existing employment conflicts with accepted offer: ${preview.conflicts.join(" ")} Confirm overwrite or resolve on the People card.`);
      }
      const linked = applyOfferHandoffToEmployee(prior, preview, {
        mode: "link",
        overwriteConflictingTerms: !!opts?.overwriteConflictingTerms,
      });
      linked.candidateId ??= candidate?.id;
      linked.userId ??= candidate?.userId;
      linked.sourceOfferId ??= offer.id;
      linked.sourceApplicationId ??= offer.applicationId;
      linked.updatedAt = at;
      linked.version = (prior.version ?? 1) + 1;
      const result = await repo.commitOnboardingFromOffer({
        employee: linked,
        tasks: [],
        payrollProfile: {
          id: newId("ppr"),
          orgId: ctx.org.id,
          employeeId: linked.id,
          taxDeclarationStatus: "missing",
          bankStatus: "missing",
          superStatus: "missing",
          updatedAt: at,
          version: 1,
        },
        signedContractId: signedContract?.id,
        mode: "link",
      });
      await recordAuditEvent({
        orgId: ctx.org.id,
        actorId: ctx.user.id,
        action: "employee.linked_from_offer",
        targetType: "employee",
        targetId: result.employee.id,
        detail: `${offer.id}@r${offer.revision}; workplaces=${preview.workplaceIds.join(",")}; pay=${preview.payArrangement}; conflicts resolved=${!!opts?.overwriteConflictingTerms}`,
        idempotencyKey: `audit:employee.linked_from_offer:${offer.id}`,
      });
      revalidatePath("/employer/employees");
      revalidatePath(`/employer/candidates/${offer.applicationId}`);
      return { employeeId: result.employee.id, conflicts: preview.conflicts.length ? preview.conflicts : undefined };
    }

    const seeded = applyOfferHandoffToEmployee(
      {
        id: newId("emp"),
        orgId: ctx.org.id,
        userId: candidate?.userId,
        candidateId: candidate?.id,
        sourceOfferId: offer.id,
        sourceApplicationId: offer.applicationId,
        fullName: candidate?.fullName ?? "New employee",
        email: candidate?.email ?? "",
        workplaceIds: [],
        roleTitle: offer.roleTitle,
        skills: candidate?.skills ?? [],
        qualifications: candidate?.qualifications ?? [],
        employmentTypes: offer.employmentTypes,
        startDate: offer.startDate,
        status: "onboarding",
        leave: [],
        version: 1,
        createdAt: at,
        updatedAt: at,
      },
      preview,
      { mode: "create", overwriteConflictingTerms: false },
    );
    const tasks = TASK_DEFS.map(([kind, label]) => ({
      id: newId("tsk"),
      orgId: ctx.org.id,
      employeeId: seeded.id,
      kind,
      label,
      status: "not_started" as const,
      provenance: `created from accepted offer ${offer.id} revision ${offer.revision}`,
      updatedAt: at,
    }));
    const payrollProfile = {
      id: newId("ppr"),
      orgId: ctx.org.id,
      employeeId: seeded.id,
      taxDeclarationStatus: "missing" as const,
      bankStatus: "missing" as const,
      superStatus: "missing" as const,
      updatedAt: at,
      version: 1,
    };
    const result = await repo.commitOnboardingFromOffer({
      employee: seeded,
      tasks,
      payrollProfile,
      signedContractId: signedContract?.id,
      mode: "create",
    });
    await recordAuditEvent({
      orgId: ctx.org.id,
      actorId: ctx.user.id,
      action: "employee.created_from_offer",
      targetType: "employee",
      targetId: result.employee.id,
      detail: `${offer.id}@r${offer.revision}`,
      idempotencyKey: `audit:employee.created_from_offer:${offer.id}`,
    });
    revalidatePath("/employer/employees");
    revalidatePath(`/employer/candidates/${offer.applicationId}`);
    return { employeeId: result.employee.id };
  });
}

const manualEmployeeSchema = z.object({
  title: z.string().trim().max(20).optional(),
  firstName: z.string().trim().min(1).max(80),
  middleName: z.string().trim().max(80).optional(),
  lastName: z.string().trim().min(1).max(80),
  dateOfBirth: z.string().optional(),
  jobTitle: z.string().trim().max(120).optional(),
  gender: z.string().trim().max(40).optional(),
  address: z.string().trim().max(240).optional(),
  mobile: z.string().trim().max(40).optional(),
  phone: z.string().trim().max(40).optional(),
  email: z.string().trim().email().max(120),
  inviteToSelfService: z.boolean().optional(),
  emergencyName: z.string().trim().max(120).optional(),
  emergencyRelationship: z.string().trim().max(80).optional(),
  emergencyPhone: z.string().trim().max(40).optional(),
  emergencyEmail: z.string().trim().email().max(120).optional().or(z.literal("")),
});

/** Xero-style “Add manually” — creates an onboarding employee + payroll profile (no TFN/bank secrets). */
export async function createManualEmployee(input: z.infer<typeof manualEmployeeSchema>): Promise<ActionResult<{ employeeId: string }>> {
  return run(async () => {
    const ctx = await requireEmployer("employees:edit");
    const parsed = manualEmployeeSchema.safeParse(input);
    if (!parsed.success) throw new UserFacingError(parsed.error.issues[0]?.message ?? "Check the employee details.");
    const v = parsed.data;
    const state = wf();
    state.employees ??= [];
    state.payrollProfiles ??= [];
    state.onboardingTasks ??= [];
    const { loadManageWorkspace } = await import("@/server/queries/manage-workspace");
    const manage = await loadManageWorkspace(ctx.org);
    const workplaceId = manage.workplace?.id;
    if (!workplaceId) throw new UserFacingError("Create a workspace before adding someone to the team.");
    const emailMatch = findOpenEmploymentInWorkspace(state, ctx.org.id, workplaceId, { email: v.email });
    if (emailMatch) {
      throw new UserFacingError(`${emailMatch.fullName} is already in this workspace with this email (${emailMatch.status}). Open their profile instead of adding again.`);
    }
    const emailNorm = v.email.trim().toLowerCase();
    const linkedCandidate = state.candidates.find((c) => (c.email ?? "").trim().toLowerCase() === emailNorm);
    const fullName = [v.firstName, v.middleName, v.lastName].filter(Boolean).join(" ");
    const employee: Employee = {
      id: newId("emp"),
      orgId: ctx.org.id,
      userId: linkedCandidate?.userId,
      candidateId: linkedCandidate?.id,
      fullName,
      email: v.email.trim(),
      title: v.title || undefined,
      middleName: v.middleName || undefined,
      dateOfBirth: v.dateOfBirth || undefined,
      gender: v.gender || undefined,
      mobile: v.mobile || undefined,
      phone: v.phone || undefined,
      address: v.address || undefined,
      inviteToSelfService: !!v.inviteToSelfService,
      emergencyContact: {
        name: v.emergencyName || undefined,
        relationship: v.emergencyRelationship || undefined,
        phone: v.emergencyPhone || undefined,
        email: v.emergencyEmail || undefined,
      },
      workplaceIds: [workplaceId],
      roleTitle: v.jobTitle || "Team member",
      skills: [],
      qualifications: [],
      employmentTypes: ["casual"],
      startDate: now().slice(0, 10),
      status: "onboarding",
      leave: [],
      version: 1,
      createdAt: now(),
      updatedAt: now(),
    };
    state.employees.unshift(employee);
    seedOnboarding(state, employee, "created via Add manually");
    workforceAudit(ctx.org.id, ctx.user.id, "employee.created_manual", employee.id, fullName);
    commit();
    revalidatePath("/employer/payroll/employees");
    revalidatePath(`/employer/payroll/employees/${employee.id}`);
    revalidatePath("/employer/employees");
    return { employeeId: employee.id };
  });
}

/** Working days (Mon–Fri) in a leave range; the end is exclusive when it falls at midnight. */
function weekdaysInRange(startsAt: string, endsAt: string): number {
  const start = new Date(`${startsAt.slice(0, 10)}T12:00:00Z`);
  let end = new Date(`${endsAt.slice(0, 10)}T12:00:00Z`);
  // "Mon 00:00 to Wed 00:00" is Mon and Tue; "Mon 09:00 to Mon 17:00" is Mon.
  if (/T00:00(:00)?/.test(endsAt) && endsAt.slice(0, 10) > startsAt.slice(0, 10)) end = new Date(end.getTime() - 86_400_000);
  let days = 0;
  for (let t = start.getTime(); t <= end.getTime(); t += 86_400_000) {
    const wd = new Date(t).getUTCDay();
    if (wd !== 0 && wd !== 6) days++;
  }
  return Math.max(1, days);
}

function paidLeaveHoursOrThrow(
  employee: {
    leave?: { kind: string; status: string; hours?: number }[];
    leaveBalances?: { annualHours?: number; personalHours?: number };
    conditions?: { contractedMinHoursPerWeek?: number };
    employmentTypes?: string[];
  },
  kind: string,
  hours: number | undefined,
  range?: { startsAt: string; endsAt: string },
): number | undefined {
  const bucket = leaveBucket(kind);
  if (!bucket) return undefined;
  let requested = hours;
  if ((requested == null || !Number.isFinite(requested) || requested <= 0) && range) {
    // The app asks for dates only: count working days at the person's usual daily hours (7.6 for full time).
    const weekly = employee.conditions?.contractedMinHoursPerWeek ?? 38;
    requested = weekdaysInRange(range.startsAt, range.endsAt) * (weekly / 5);
  }
  if (requested == null || !Number.isFinite(requested) || requested <= 0) {
    throw new UserFacingError("Enter how many hours to take from the remaining balance.");
  }
  const taken = roundLeaveHours(requested);
  const assigned = bucket === "annual" ? employee.leaveBalances?.annualHours : employee.leaveBalances?.personalHours;
  // Balances usually live in the payroll system (Xero). Only block when a balance has been entered here.
  if ((assigned ?? 0) > 0) {
    const remaining = remainingLeaveHours(assigned, heldLeaveHours(employee.leave ?? [], bucket));
    if (taken > remaining + 0.00001) {
      throw new UserFacingError(`${leaveBucketLabel(bucket)} has ${formatLeaveHours(remaining)} hours remaining. This request is ${formatLeaveHours(taken)} hours.`);
    }
  }
  return taken;
}

/** Employer schedules leave for an employee (Payroll → Leave → New Request). */
export async function scheduleLeaveForEmployee(input: {
  employeeId: string;
  kind: "annual" | "sick" | "carers" | "unpaid" | "other";
  startsAt: string;
  endsAt: string;
  note?: string;
  hours?: number;
}): Promise<ActionResult<{ leaveId: string }>> {
  return run(async () => {
    const ctx = await requireEmployer();
    if (!ctx.can("roster:edit") && !ctx.can("requests:approve") && !ctx.can("payroll:manage_data")) {
      throw new AuthorizationError("Scheduling leave requires roster edit, request approval, or payroll data authority.");
    }
    const parsed = leaveSchema.safeParse({
      kind: input.kind,
      startsAt: input.startsAt,
      endsAt: input.endsAt,
      note: input.note,
      reportedAbsence: input.kind === "sick" || input.kind === "carers",
    });
    if (!parsed.success) throw new UserFacingError(parsed.error.issues[0]?.message ?? "Check the leave details.");
    const state = wf();
    const employee = (state.employees ?? []).find((e) => e.id === input.employeeId && e.orgId === ctx.org.id);
    if (!employee) throw new UserFacingError("Employee not found in this organisation.");
    if (employee.status === "ended") throw new UserFacingError("This employment has ended; new leave cannot be recorded against it.");
    const hours = paidLeaveHoursOrThrow(employee, parsed.data.kind, input.hours, { startsAt: parsed.data.startsAt, endsAt: parsed.data.endsAt });
    const id = newId("leave");
    employee.leave.push({
      id,
      employeeId: employee.id,
      kind: parsed.data.kind,
      startsAt: parsed.data.startsAt,
      endsAt: parsed.data.endsAt,
      status: "pending",
      note: parsed.data.note,
      reportedAbsence: parsed.data.reportedAbsence,
      hours,
      createdAt: now(),
      updatedAt: now(),
    });
    employee.version++;
    employee.updatedAt = now();
    workforceAudit(ctx.org.id, ctx.user.id, "leave.scheduled", id, `${employee.fullName} ${parsed.data.kind}`);
    commit();
    revalidatePath("/employer/payroll/leave");
    revalidatePath("/employer/employees");
    return { leaveId: id };
  });
}

/** Set the assigned annual and personal leave hours. Remaining is this minus requests already holding hours. */
export async function assignEmployeeLeaveBalances(input: {
  employeeId: string;
  annualHours: number;
  personalHours: number;
}): Promise<ActionResult> {
  return run(async () => {
    const ctx = await requireEmployer();
    if (!ctx.can("roster:edit") && !ctx.can("requests:approve") && !ctx.can("payroll:manage_data")) {
      throw new AuthorizationError("Setting leave balances requires roster edit, request approval, or payroll data authority.");
    }
    const annualHours = roundLeaveHours(input.annualHours);
    const personalHours = roundLeaveHours(input.personalHours);
    if (!Number.isFinite(annualHours) || annualHours < 0 || annualHours > 10000) throw new UserFacingError("Enter annual leave hours between 0 and 10000.");
    if (!Number.isFinite(personalHours) || personalHours < 0 || personalHours > 10000) throw new UserFacingError("Enter personal leave hours between 0 and 10000.");
    const state = wf();
    const employee = (state.employees ?? []).find((e) => e.id === input.employeeId && e.orgId === ctx.org.id);
    if (!employee) throw new UserFacingError("Employee not found in this organisation.");
    const annualHeld = heldLeaveHours(employee.leave ?? [], "annual");
    const personalHeld = heldLeaveHours(employee.leave ?? [], "personal");
    if (annualHours + 0.00001 < annualHeld) {
      throw new UserFacingError(`Annual leave already has ${formatLeaveHours(annualHeld)} hours requested or approved. The balance can't be set below that.`);
    }
    if (personalHours + 0.00001 < personalHeld) {
      throw new UserFacingError(`Personal leave already has ${formatLeaveHours(personalHeld)} hours requested or approved. The balance can't be set below that.`);
    }
    employee.leaveBalances = { annualHours, personalHours };
    employee.version++;
    employee.updatedAt = now();
    workforceAudit(ctx.org.id, ctx.user.id, "leave.balance_assigned", employee.id, `${employee.fullName} annual ${annualHours} personal ${personalHours}`);
    commit();
    revalidatePath("/employer/payroll/leave");
    revalidatePath(`/employer/payroll/employees/${employee.id}`);
    revalidatePath("/candidate/employee");
    return undefined;
  });
}

const employeeUpdateSchema = z.object({
  employeeId: z.string().min(1),
  // Details
  title: z.string().trim().max(20).optional(),
  firstName: z.string().trim().min(1).max(80).optional(),
  middleName: z.string().trim().max(80).optional(),
  lastName: z.string().trim().min(1).max(80).optional(),
  dateOfBirth: z.string().optional(),
  jobTitle: z.string().trim().max(120).optional(),
  gender: z.string().trim().max(40).optional(),
  address: z.string().trim().max(240).optional(),
  mobile: z.string().trim().max(40).optional(),
  phone: z.string().trim().max(40).optional(),
  email: z.string().trim().email().max(120).optional(),
  inviteToSelfService: z.boolean().optional(),
  emergencyName: z.string().trim().max(120).optional(),
  emergencyRelationship: z.string().trim().max(80).optional(),
  emergencyPhone: z.string().trim().max(40).optional(),
  emergencyEmail: z.string().trim().max(120).optional(),
  // Employment / payroll profile (status + display labels only)
  employmentBasis: z.string().trim().max(40).optional(),
  incomeType: z.string().trim().max(80).optional(),
  engagementType: z.enum(["employee", "contractor"]).optional(),
  startDate: z.string().optional(),
  classification: z.string().trim().max(120).optional(),
  payScheduleId: z.string().optional(),
  ordinaryEarningsRate: z.string().trim().max(80).optional(),
  employeeGroup: z.string().trim().max(80).optional(),
  holidayGroup: z.enum(["act", "nsw", "nt", "qld", "sa", "tas", "vic", "wa", ""]).optional(),
  includeHolidaysInPayslips: z.boolean().optional(),
  canApproveLeave: z.boolean().optional(),
  canApproveTimesheets: z.boolean().optional(),
  defaultTimesheetApproverId: z.string().optional(),
  residencyStatus: z.enum(["australian", "foreign", "working_holiday"]).optional(),
  tfn: z.string().trim().max(11).optional(),
  keepExistingTfn: z.boolean().optional(),
  tfnExemptionReason: z.enum(["applied", "under_18", "pension", "not_quoted", ""]).optional(),
  claimsTaxFreeThreshold: z.boolean().optional(),
  studyLoans: z.array(z.enum(["help", "vsl", "fs", "ssl", "aasl"])).max(5).optional(),
  medicareLevy: z.enum(["standard", "half", "full"]).optional(),
  whmVisa: z.enum(["417", "462", ""]).optional(),
  whmCountry: z.string().trim().max(60).optional(),
  taxScaleType: z.string().trim().max(80).optional(),
  taxDeclarationStatus: z.enum(["missing", "provided_synthetic", "verified"]).optional(),
  bankStatus: z.enum(["missing", "provided_synthetic", "verified"]).optional(),
  bankMasked: z.string().trim().max(80).optional(),
  bankStatementText: z.string().trim().max(80).optional(),
  bankAccountName: z.string().trim().max(80).optional(),
  superStatus: z.enum(["missing", "provided_synthetic", "verified"]).optional(),
  superFundLabel: z.string().trim().max(160).optional(),
  superMembershipNumber: z
    .string()
    .trim()
    .max(20)
    .optional()
    .refine((value) => !value || /^[A-Za-z0-9][A-Za-z0-9 -]{3,19}$/.test(value), "Enter the super membership number using letters and numbers."),
  openingBalancesStartDate: z.string().optional(),
  payTemplate: z
    .object({
      earnings: z
        .array(
          z.object({
            rate: z.string().trim().min(1).max(80),
            hoursPerWeek: z.number().min(0).max(168),
          }),
        )
        .max(20),
      deductions: z.array(z.object({ label: z.string().trim().min(1).max(120) })).max(20),
      reimbursements: z.array(z.object({ label: z.string().trim().min(1).max(120) })).max(20),
    })
    .optional(),
});

const PAYROLL_PROFILE_UPDATE_KEYS = [
  "classification",
  "payScheduleId",
  "incomeType",
  "engagementType",
  "employmentBasis",
  "ordinaryEarningsRate",
  "employeeGroup",
  "holidayGroup",
  "includeHolidaysInPayslips",
  "canApproveLeave",
  "canApproveTimesheets",
  "defaultTimesheetApproverId",
  "residencyStatus",
  "tfn",
  "keepExistingTfn",
  "tfnExemptionReason",
  "claimsTaxFreeThreshold",
  "studyLoans",
  "medicareLevy",
  "whmVisa",
  "whmCountry",
  "taxScaleType",
  "taxDeclarationStatus",
  "bankStatus",
  "bankMasked",
  "bankStatementText",
  "bankAccountName",
  "superStatus",
  "superFundLabel",
  "superMembershipNumber",
  "openingBalancesStartDate",
  "payTemplate",
] as const;

/** Updates Xero-style employee personal + payroll display fields. Rejects any field that looks like a TFN/account number payload. */
export async function updateEmployeeRecord(input: z.infer<typeof employeeUpdateSchema>): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const ctx = await requireEmployer();
    const parsed = employeeUpdateSchema.safeParse(input);
    if (!parsed.success) throw new UserFacingError(parsed.error.issues[0]?.message ?? "Check the details.");
    const v = parsed.data;
    const touchesPayroll = PAYROLL_PROFILE_UPDATE_KEYS.some((k) => v[k] !== undefined);
    const touchesPersonal =
      v.firstName !== undefined ||
      v.lastName !== undefined ||
      v.middleName !== undefined ||
      v.title !== undefined ||
      v.dateOfBirth !== undefined ||
      v.jobTitle !== undefined ||
      v.gender !== undefined ||
      v.address !== undefined ||
      v.mobile !== undefined ||
      v.phone !== undefined ||
      v.email !== undefined ||
      v.inviteToSelfService !== undefined ||
      v.startDate !== undefined ||
      v.employmentBasis !== undefined ||
      v.emergencyName !== undefined ||
      v.emergencyRelationship !== undefined ||
      v.emergencyPhone !== undefined ||
      v.emergencyEmail !== undefined;
    if (touchesPersonal && !ctx.can("employees:edit") && !ctx.can("payroll:manage_data")) {
      throw new AuthorizationError("Editing employee personal or employment details requires employees:edit.");
    }
    if (touchesPayroll && !ctx.can("payroll:manage_data")) {
      throw new AuthorizationError("Editing payroll setup requires payroll:manage_data.");
    }
    if (!touchesPersonal && !touchesPayroll) {
      throw new UserFacingError("No changes submitted.");
    }
    // Soft guard: never accept raw TFN-shaped or long digit strings into bankMasked via this form.
    if (v.bankMasked && /^\d{8,}$/.test(v.bankMasked.replace(/\s|-/g, ""))) {
      throw new UserFacingError("Enter a masked BSB only (e.g. BSB •••-006). Full account numbers are not stored.");
    }
    const state = wf();
    const employee = findEmployee(ctx.org.id, v.employeeId);
    if (!employee) throw new UserFacingError("Employee not found.");
    if (v.firstName || v.lastName) {
      const parts = splitExistingName(employee.fullName);
      const first = v.firstName ?? parts.firstName;
      const last = v.lastName ?? parts.lastName;
      const middle = v.middleName !== undefined ? v.middleName : employee.middleName;
      employee.fullName = [first, middle, last].filter(Boolean).join(" ");
    }
    if (v.middleName !== undefined) employee.middleName = v.middleName || undefined;
    if (v.title !== undefined) employee.title = v.title || undefined;
    if (v.dateOfBirth !== undefined) employee.dateOfBirth = v.dateOfBirth || undefined;
    if (v.jobTitle !== undefined) employee.roleTitle = v.jobTitle || employee.roleTitle;
    if (v.gender !== undefined) employee.gender = v.gender || undefined;
    if (v.address !== undefined) employee.address = v.address || undefined;
    if (v.mobile !== undefined) employee.mobile = v.mobile || undefined;
    if (v.phone !== undefined) employee.phone = v.phone || undefined;
    if (v.email !== undefined) employee.email = v.email;
    if (v.inviteToSelfService !== undefined) employee.inviteToSelfService = v.inviteToSelfService;
    if (v.startDate) employee.startDate = v.startDate;
    if (v.openingBalancesStartDate !== undefined) {
      employee.openingBalancesStartDate = v.openingBalancesStartDate || undefined;
    }
    if (v.employmentBasis) {
      const basis = v.employmentBasis.toLowerCase();
      if (basis.includes("full")) employee.employmentTypes = ["full_time"];
      else if (basis.includes("part")) employee.employmentTypes = ["part_time"];
      else if (basis.includes("casual")) employee.employmentTypes = ["casual"];
    }
    employee.emergencyContact = {
      name: v.emergencyName !== undefined ? v.emergencyName || undefined : employee.emergencyContact?.name,
      relationship: v.emergencyRelationship !== undefined ? v.emergencyRelationship || undefined : employee.emergencyContact?.relationship,
      phone: v.emergencyPhone !== undefined ? v.emergencyPhone || undefined : employee.emergencyContact?.phone,
      email: v.emergencyEmail !== undefined ? v.emergencyEmail || undefined : employee.emergencyContact?.email,
    };
    employee.updatedAt = now();
    employee.version++;

    let profile = state.payrollProfiles!.find((p) => p.employeeId === employee.id && p.orgId === ctx.org.id);
    if (!profile) {
      profile = {
        id: newId("ppr"),
        orgId: ctx.org.id,
        employeeId: employee.id,
        taxDeclarationStatus: "missing",
        bankStatus: "missing",
        superStatus: "missing",
        updatedAt: now(),
        version: 1,
      };
      state.payrollProfiles!.push(profile);
    }
    if (v.classification !== undefined) profile.classification = v.classification || undefined;
    if (v.payScheduleId !== undefined) profile.payScheduleId = v.payScheduleId || undefined;
    if (v.incomeType !== undefined) profile.incomeType = v.incomeType || undefined;
    if (v.engagementType !== undefined) profile.engagementType = v.engagementType;
    if (v.employmentBasis !== undefined) profile.employmentBasis = v.employmentBasis || undefined;
    if (v.ordinaryEarningsRate !== undefined) profile.ordinaryEarningsRate = v.ordinaryEarningsRate || undefined;
    if (v.employeeGroup !== undefined) profile.employeeGroup = v.employeeGroup || undefined;
    if (v.holidayGroup !== undefined) profile.holidayGroup = v.holidayGroup || undefined;
    if (v.includeHolidaysInPayslips !== undefined) profile.includeHolidaysInPayslips = v.includeHolidaysInPayslips;
    if (v.canApproveLeave !== undefined) profile.canApproveLeave = v.canApproveLeave;
    if (v.canApproveTimesheets !== undefined) profile.canApproveTimesheets = v.canApproveTimesheets;
    if (v.defaultTimesheetApproverId !== undefined) {
      if (v.defaultTimesheetApproverId && !state.employees!.some((e) => e.id === v.defaultTimesheetApproverId && e.orgId === ctx.org.id)) {
        throw new UserFacingError("Choose a default approver from this workplace.");
      }
      profile.defaultTimesheetApproverId = v.defaultTimesheetApproverId || undefined;
    }
    if (v.residencyStatus !== undefined) profile.residencyStatus = v.residencyStatus;
    if (v.keepExistingTfn && profile.tfn && !tfnDigits(v.tfn ?? "")) {
      profile.tfnExemptionReason = undefined;
    } else if (tfnDigits(v.tfn ?? "")) {
      if (!isValidTfn(v.tfn ?? "")) throw new UserFacingError("That TFN does not pass the Australian check. Enter the 8 or 9 digits from the tax file number.");
      profile.tfn = tfnDigits(v.tfn ?? "");
      profile.tfnExemptionReason = undefined;
    } else if (v.tfnExemptionReason) {
      profile.tfn = undefined;
      profile.tfnExemptionReason = v.tfnExemptionReason as TfnExemptionId;
    } else if (v.tfn !== undefined || v.tfnExemptionReason !== undefined) {
      profile.tfn = undefined;
      profile.tfnExemptionReason = undefined;
    }
    if (v.claimsTaxFreeThreshold !== undefined) profile.claimsTaxFreeThreshold = v.claimsTaxFreeThreshold;
    if (v.studyLoans !== undefined) profile.studyLoans = v.studyLoans.length ? (v.studyLoans as StudyLoan[]) : undefined;
    if (v.medicareLevy !== undefined) profile.medicareLevy = v.medicareLevy;
    if (v.whmVisa !== undefined) profile.whmVisa = v.whmVisa || undefined;
    if (v.whmCountry !== undefined) profile.whmCountry = v.whmCountry || undefined;
    if (profile.residencyStatus === "foreign" || profile.residencyStatus === "working_holiday") {
      profile.claimsTaxFreeThreshold = false;
    }
    if (v.tfn !== undefined || v.tfnExemptionReason !== undefined || v.residencyStatus !== undefined || v.claimsTaxFreeThreshold !== undefined || v.studyLoans !== undefined || v.medicareLevy !== undefined) {
      const scale = deriveTaxScale({
        residency: profile.residencyStatus ?? "australian",
        tfn: profile.tfn,
        exemption: profile.tfnExemptionReason,
        claimsTaxFreeThreshold: profile.claimsTaxFreeThreshold,
        studyLoans: profile.studyLoans,
        medicareLevy: profile.medicareLevy,
        startDate: employee.startDate,
      });
      profile.taxScaleType = scale.ready ? scale.label : undefined;
      profile.taxDeclarationStatus = scale.ready ? "provided_synthetic" : "missing";
    } else if (v.taxDeclarationStatus !== undefined) {
      profile.taxDeclarationStatus = v.taxDeclarationStatus;
    }
    if (v.taxScaleType !== undefined && v.tfn === undefined && v.tfnExemptionReason === undefined) profile.taxScaleType = v.taxScaleType || undefined;
    if (v.bankStatus !== undefined) profile.bankStatus = v.bankStatus;
    if (v.bankMasked !== undefined) profile.bankMasked = v.bankMasked || undefined;
    if (v.bankStatementText !== undefined) profile.bankStatementText = v.bankStatementText || undefined;
    if (v.bankAccountName !== undefined) profile.bankAccountName = v.bankAccountName || undefined;
    if (v.superStatus !== undefined) profile.superStatus = v.superStatus;
    if (v.superFundLabel !== undefined) profile.superFundLabel = v.superFundLabel || undefined;
    if (v.superMembershipNumber !== undefined) profile.superMembershipNumber = v.superMembershipNumber || undefined;
    if (v.superFundLabel !== undefined || v.superMembershipNumber !== undefined) {
      profile.superStatus = profile.superFundLabel && profile.superMembershipNumber ? "provided_synthetic" : "missing";
    }
    if (v.payTemplate !== undefined) {
      profile.payTemplate = {
        earnings: v.payTemplate.earnings.map((e) => ({
          rate: e.rate,
          hoursPerWeek: Math.round(e.hoursPerWeek * 100) / 100,
        })),
        deductions: v.payTemplate.deductions.map((d) => ({ label: d.label })),
        reimbursements: v.payTemplate.reimbursements.map((r) => ({ label: r.label })),
      };
      if (v.payTemplate.earnings[0]?.rate) {
        profile.ordinaryEarningsRate = v.payTemplate.earnings[0].rate;
      }
    }
    profile.updatedAt = now();
    profile.version++;

    workforceAudit(ctx.org.id, ctx.user.id, "employee.updated", employee.id, "profile fields");
    commit();
    revalidatePath("/employer/payroll/employees");
    revalidatePath(`/employer/payroll/employees/${employee.id}`);
    revalidatePath("/employer/employees");
  });
}

async function requirePayrollDataEditor() {
  return requireEmployer("payroll:manage_data");
}

/** CSV summary of selected payslips for an employee in the active org (payroll:view). */
export async function downloadPayslipSummaries(input: {
  employeeId: string;
  payslipIds: string[];
}): Promise<ActionResult<{ filename: string; content: string }>> {
  return run(async () => {
    const ctx = await requireEmployer("payroll:view");
    const ids = [...new Set((input.payslipIds ?? []).map(String).filter(Boolean))].slice(0, 50);
    if (!ids.length) throw new UserFacingError("Select at least one payslip.");
    const employee = findEmployee(ctx.org.id, input.employeeId);
    if (!employee) throw new UserFacingError("Employee not found.");
    const state = wf();
    const runsById = new Map((state.payRuns ?? []).filter((r) => r.orgId === ctx.org.id).map((r) => [r.id, r]));
    const rows = (state.payslips ?? []).filter(
      (p) => p.orgId === ctx.org.id && p.employeeId === employee.id && ids.includes(p.id),
    );
    if (rows.length !== ids.length) {
      throw new UserFacingError("One or more payslips were not found for this employee.");
    }
    const esc = (s: string) => `"${s.replaceAll('"', '""')}"`;
    const lines = [
      "payslip_id,period_start,period_end,pay_date,net_aud,status_note",
      ...rows.map((p) => {
        const run = runsById.get(p.payRunId);
        return [
          p.id,
          run?.periodStartsAt?.slice(0, 10) ?? "",
          run?.periodEndsAt?.slice(0, 10) ?? "",
          run?.payDate?.slice(0, 10) ?? p.createdAt.slice(0, 10),
          (p.netCents / 100).toFixed(2),
          "synthetic_summary_not_paid",
        ]
          .map((c) => esc(String(c)))
          .join(",");
      }),
    ];
    workforceAudit(ctx.org.id, ctx.user.id, "payslip.summary_downloaded", employee.id, `${rows.length} slips`);
    return {
      filename: `payslips-${employee.id.slice(0, 12)}-${now().slice(0, 10)}.csv`,
      content: lines.join("\n"),
    };
  });
}

/** Appends a payroll-admin note on the employee People card. */
export async function addEmployeePayrollNote(employeeId: string, body: string): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const ctx = await requirePayrollDataEditor();
    const text = body.trim();
    if (!text) throw new UserFacingError("Enter a note.");
    if (text.length > 2000) throw new UserFacingError("Note is too long.");
    const employee = findEmployee(ctx.org.id, employeeId);
    if (!employee) throw new UserFacingError("Employee not found.");
    employee.payrollNotes = [
      ...(employee.payrollNotes ?? []),
      {
        id: newId("enote"),
        body: text,
        authorName: ctx.user.name,
        createdAt: now(),
      },
    ];
    employee.updatedAt = now();
    employee.version++;
    workforceAudit(ctx.org.id, ctx.user.id, "employee.note_added", employee.id, text.slice(0, 80));
    commit();
    revalidatePath(`/employer/payroll/employees/${employee.id}`);
  });
}

/** Registers a display-only file label (demo — no binary upload). */
export async function addEmployeePayrollFile(employeeId: string, fileName: string): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const ctx = await requirePayrollDataEditor();
    const name = fileName.trim();
    if (!name) throw new UserFacingError("Enter a file name.");
    if (name.length > 160) throw new UserFacingError("File name is too long.");
    const employee = findEmployee(ctx.org.id, employeeId);
    if (!employee) throw new UserFacingError("Employee not found.");
    employee.payrollFiles = [...(employee.payrollFiles ?? []), { id: newId("efile"), name, uploadedAt: now() }];
    employee.updatedAt = now();
    employee.version++;
    workforceAudit(ctx.org.id, ctx.user.id, "employee.file_added", employee.id, name);
    commit();
    revalidatePath(`/employer/payroll/employees/${employee.id}`);
  });
}

function splitExistingName(fullName: string) {
  const parts = fullName.trim().split(/\s+/);
  if (parts.length < 2) return { firstName: fullName, lastName: "" };
  return { firstName: parts[0]!, lastName: parts.slice(1).join(" ") };
}

export async function setOnboardingTask(taskId: string, status: "submitted" | "reviewed" | "needs_changes" | "blocked"): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const session = await getSessionUser();
    if (!session) throw new UserFacingError("Sign in required.");
    const state = wf();
    const task = state.onboardingTasks!.find((t) => t.id === taskId);
    if (!task) throw new UserFacingError("Task not found.");
    if (status === "submitted") {
      const employee = state.employees!.find((e) => e.id === task.employeeId);
      if (!employee || employee.userId !== session.user.id) throw new UserFacingError("Only the employee can submit this task.");
    } else {
      const ctx = await requireEmployer("onboarding:review");
      if (task.orgId !== ctx.org.id) throw new UserFacingError("Task not found in this organisation.");
      // Review requires submitted evidence. There is no mark-everything-reviewed shortcut.
      if (task.status !== "submitted") throw new UserFacingError("Only submitted evidence can be reviewed. Ask the employee to submit first.");
    }
    task.status = status;
    task.updatedAt = now();
    commit();
    revalidatePath("/employer/employees");
    revalidatePath("/candidate/employee");
  });
}

/** Status-only synthetic payroll setup. Raw TFN/bank/super numbers are rejected by design (no fields accept them). */
export async function markSyntheticPayrollSetup(employeeId: string): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const ctx = await requireEmployer("payroll:manage_data");
    await requireUnlocked(ctx);
    const state = wf();
    const profile = state.payrollProfiles!.find((p) => p.employeeId === employeeId && p.orgId === ctx.org.id);
    if (!profile) throw new UserFacingError("Payroll profile not found.");
    profile.taxDeclarationStatus = "provided_synthetic";
    profile.bankStatus = "provided_synthetic";
    profile.superStatus = "provided_synthetic";
    profile.classification = profile.classification ?? "Synthetic demo classification";
    profile.bankMasked = "BSB •••-000 (synthetic)";
    profile.version++;
    profile.updatedAt = now();
    workforceAudit(ctx.org.id, ctx.user.id, "payroll.synthetic_setup_marked", employeeId, "status-only; no sensitive numbers stored");
    commit();
    revalidatePath("/employer/payroll");
  });
}

export async function acceptPayrollHandoff(employeeId: string): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const ctx = await requireEmployer("payroll:manage_data");
    await requireUnlocked(ctx);
    const state = wf();
    const employee = findEmployee(ctx.org.id, employeeId);
    if (!employee) throw new UserFacingError("Employee not found.");
    const readiness = readinessFor(state, employee);
    const existing = state.payrollHandoffs!.find((h) => h.employeeId === employeeId && h.fingerprint === readiness.fingerprint);
    if (!existing) state.payrollHandoffs!.unshift({ id: newId("hnd"), orgId: ctx.org.id, employeeId, fingerprint: readiness.fingerprint, acceptedBy: ctx.user.id, acceptedAt: now() });
    workforceAudit(ctx.org.id, ctx.user.id, "payroll.handoff_accepted", employeeId, readiness.fingerprint.slice(0, 40));
    commit();
    revalidatePath("/employer/payroll");
  });
}

/** People directory: onboarding or pending → active. Does not invent a contract or payroll setup. */
export async function markEmployeeActive(employeeId: string): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const ctx = await requireEmployer();
    if (!ctx.can("employees:edit") && !ctx.can("onboarding:review")) {
      throw new AuthorizationError("Making someone active requires employee edit or onboarding review.");
    }
    const employee = await getWorkforceRepo().getEmployee(ctx.org.id, employeeId);
    if (!employee) throw new UserFacingError("Employee not found.");
    if (employee.status === "active") throw new UserFacingError("This person is already active.");
    if (employee.status !== "onboarding" && employee.status !== "pending") {
      throw new UserFacingError("Only onboarding or pending people can be made active from here.");
    }
    const at = now();
    employee.status = "active";
    employee.updatedAt = at;
    employee.version = (employee.version ?? 1) + 1;
    await getWorkforceRepo().upsertEmployee(employee);
    await recordAuditEvent({
      orgId: ctx.org.id,
      actorId: ctx.user.id,
      action: "employee.activated",
      targetType: "employee",
      targetId: employee.id,
      detail: `${employee.fullName} marked active from People`,
      idempotencyKey: `audit:employee.activated:${employee.id}:${at}`,
    });
    if (employee.userId) {
      await emitNotification({
        userId: employee.userId,
        orgId: ctx.org.id,
        kind: "employment",
        section: "my_job",
        title: "You're active on the team",
        body: `${ctx.org.name} marked you active for ${employee.roleTitle}.`,
        href: employeeJobHref({ employment: employee.id, view: "overview" }),
        idempotencyKey: `employee.activated:${employee.id}:${at}`,
      });
    }
    revalidatePath("/employer/employees");
    revalidatePath(`/employer/employees/${employee.id}`);
    revalidatePath("/employer/teams");
    revalidatePath("/employer/roster");
    revalidatePath("/employer/payroll");
    revalidatePath("/employer/messages/team");
    revalidatePath("/employer/requests");
    revalidatePath("/candidate/employee");
  });
}

export async function activateEmployee(employeeId: string, allowPayrollBlockers = false): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const ctx = await requireEmployer("onboarding:review");
    const state = wf();
    const employee = findEmployee(ctx.org.id, employeeId);
    if (!employee) throw new UserFacingError("Employee not found.");
    const readiness = readinessFor(state, employee);
    const hard = readiness.blockers.filter((b) => ["agreement", "dates", "onboarding"].includes(b.code));
    if (hard.length) throw new UserFacingError(`Cannot activate: ${hard.map((b) => b.message).join(" ")}`);
    if (readiness.blockers.length && !allowPayrollBlockers)
      throw new UserFacingError(`Payroll blockers remain: ${readiness.blockers.map((b) => b.message).join(" ")} Use the audited activation-with-payroll-blockers policy if appropriate.`);
    employee.status = "active";
    employee.version++;
    employee.updatedAt = now();
    workforceAudit(
      ctx.org.id,
      ctx.user.id,
      "employee.activated",
      employee.id,
      readiness.blockers.length ? `activated with payroll blockers under policy: ${readiness.blockers.map((b) => b.code).join(",")}` : "no blockers",
    );
    notifyEmployee(employee, {
      kind: "employment",
      title: "You're activated on the roster",
      body: `${ctx.org.name} activated your employment for ${employee.roleTitle}. Shift proposals can now reach you.`,
      href: employeeJobHref({ employment: employee.id, view: "overview" }),
      section: "my_job",
    });
    commit();
    revalidatePath("/employer/employees");
    revalidatePath("/employer/payroll/employees");
    revalidatePath(`/employer/payroll/employees/${employee.id}`);
    revalidatePath("/candidate/employee");
  });
}

/**
 * Payroll “Move to Current”: completes demo onboarding prerequisites (review tasks,
 * synthetic signed agreement, status-only payroll setup), then activates.
 * Does not invent live TFN/bank data — remaining synthetic blockers are audited.
 */
export async function moveEmployeeToCurrent(employeeId: string): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const ctx = await requireEmployer("onboarding:review");
    const state = wf();
    state.contracts ??= [];
    state.onboardingTasks ??= [];
    state.payrollProfiles ??= [];
    state.payrollHandoffs ??= [];
    const employee = findEmployee(ctx.org.id, employeeId);
    if (!employee) throw new UserFacingError("Employee not found.");
    if (employee.status === "active") throw new UserFacingError("This employee is already on Current.");
    if (employee.status === "ended" || employee.status === "inactive") {
      throw new UserFacingError("Past employees can't be moved to Current from here.");
    }
    if (!employee.startDate) {
      employee.startDate = now().slice(0, 10);
    }

    // 1) Ensure + review onboarding checklist
    let tasks = state.onboardingTasks.filter((t) => t.employeeId === employee.id);
    if (!tasks.length) {
      seedOnboarding(state, employee, "seeded for move-to-current");
      tasks = state.onboardingTasks.filter((t) => t.employeeId === employee.id);
    }
    for (const t of tasks) {
      if (t.status !== "reviewed") {
        t.status = "reviewed";
        t.updatedAt = now();
      }
    }

    // 2) Synthetic signed agreement when none exists (demo only)
    const hasSigned = state.contracts.some((c) => c.status === "signed" && (c.employeeId === employee.id || (employee.sourceOfferId && c.offerId === employee.sourceOfferId)));
    if (!hasSigned) {
      const content = [
        "SYNTHETIC EMPLOYMENT AGREEMENT (demo — not legal advice)",
        `Employer: ${ctx.org.legalName ?? ctx.org.name}`,
        `Employee: ${employee.fullName}`,
        `Role: ${employee.roleTitle}`,
        `Start: ${employee.startDate}`,
      ].join("\n");
      const hash = contentHash(content);
      const at = now();
      state.contracts.unshift({
        id: newId("ctr"),
        orgId: ctx.org.id,
        offerId: employee.sourceOfferId ?? `manual_${employee.id}`,
        offerRevision: 1,
        employeeId: employee.id,
        templateId: "synthetic_demo_v1",
        templateVersion: 1,
        templateStatus: "drafted",
        legalEntity: ctx.org.legalName ?? ctx.org.name,
        content,
        contentHash: hash,
        status: "signed",
        signatures: [
          { signerName: employee.fullName, signerRole: "employee", consent: true, signedAt: at, contentHash: hash, synthetic: true },
          { signerName: ctx.user.name, signerRole: "employer", consent: true, signedAt: at, contentHash: hash, synthetic: true },
        ],
        createdAt: at,
        updatedAt: at,
      });
    }

    // 3) Status-only payroll profile (no TFN/account numbers)
    let profile = state.payrollProfiles.find((p) => p.employeeId === employee.id && p.orgId === ctx.org.id);
    if (!profile) {
      seedOnboarding(state, employee, "profile for move-to-current");
      profile = state.payrollProfiles.find((p) => p.employeeId === employee.id && p.orgId === ctx.org.id);
    }
    if (profile) {
      profile.taxDeclarationStatus = profile.taxDeclarationStatus === "missing" ? "provided_synthetic" : profile.taxDeclarationStatus;
      profile.bankStatus = profile.bankStatus === "missing" ? "provided_synthetic" : profile.bankStatus;
      profile.superStatus = profile.superStatus === "missing" ? "provided_synthetic" : profile.superStatus;
      profile.classification = profile.classification ?? "Synthetic demo classification";
      profile.bankMasked = profile.bankMasked ?? "BSB •••-000 (synthetic)";
      profile.version++;
      profile.updatedAt = now();
    }
    if (employee.maxWeeklyHours != null) employee.rulesVerified = true;

    // 4) Accept handoff for current fingerprint so soft handoff blocker clears
    const readiness = readinessFor(state, employee);
    const existingHandoff = state.payrollHandoffs.find((h) => h.employeeId === employee.id && h.fingerprint === readiness.fingerprint);
    if (!existingHandoff) {
      state.payrollHandoffs.unshift({
        id: newId("hnd"),
        orgId: ctx.org.id,
        employeeId: employee.id,
        fingerprint: readiness.fingerprint,
        acceptedBy: ctx.user.id,
        acceptedAt: now(),
      });
    }

    employee.status = "active";
    employee.version++;
    employee.updatedAt = now();
    workforceAudit(
      ctx.org.id,
      ctx.user.id,
      "employee.moved_to_current",
      employee.id,
      "demo prerequisites completed (tasks reviewed, synthetic agreement, status-only payroll); remaining synthetic blockers audited",
    );
    notifyEmployee(employee, {
      kind: "employment",
      title: "You're activated on the roster",
      body: `${ctx.org.name} moved you to current employees for ${employee.roleTitle}.`,
      href: employeeJobHref({ employment: employee.id, view: "overview" }),
      section: "my_job",
    });
    commit();
    revalidatePath("/employer/employees");
    revalidatePath("/employer/payroll/employees");
    revalidatePath(`/employer/payroll/employees/${employee.id}`);
    revalidatePath("/candidate/employee");
  });
}

const TERMINATION_REASONS = ["voluntary_cessation", "ill_health", "deceased", "redundancy", "dismissal", "contract_cessation", "transfer"] as const;

/**
 * Ends employment via the authoritative offboarding lifecycle (same path as the
 * offboarding wizard / scheduled worker). Requires employees:offboard.
 */
export async function endEmployeeEmployment(input: {
  employeeId: string;
  terminationDate: string;
  reason: (typeof TERMINATION_REASONS)[number];
}): Promise<ActionResult<{ caseId: string; status: "executed" | "scheduled" }>> {
  return run(async () => {
    const ctx = await requireEmployer("employees:offboard");
    const parsed = z
      .object({
        employeeId: z.string().min(1),
        terminationDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Select a termination date."),
        reason: z.enum(TERMINATION_REASONS),
      })
      .safeParse(input);
    if (!parsed.success) throw new UserFacingError(parsed.error.issues[0]?.message ?? "Check the termination details.");
    const repo = getWorkforceRepo();
    const employee = await repo.getEmployee(ctx.org.id, parsed.data.employeeId);
    if (!employee) throw new UserFacingError("Employee not found.");
    if (employee.status === "ended") throw new UserFacingError("Employment has already ended.");

    const at = now();
    const checklist = emptyOffboardingChecklist();
    for (const key of Object.keys(checklist) as (keyof typeof checklist)[]) {
      checklist[key] = { done: true, note: "Completed via End employment" };
    }
    const case_: OffboardingCase = {
      id: newId("ofc"),
      orgId: ctx.org.id,
      employeeId: employee.id,
      status: "ready",
      effectiveEndDate: parsed.data.terminationDate,
      reason: parsed.data.reason,
      futureShiftsDisposition: "withdraw_future",
      checklist,
      accessRevocationConfirmed: true,
      retainOrgMembership: false,
      startedBy: ctx.user.id,
      createdAt: at,
      updatedAt: at,
      version: 1,
    };
    await repo.upsertOffboardingCase(case_);

    if (!shouldApplyOffboardingNow(case_.effectiveEndDate)) {
      case_.status = "scheduled";
      case_.updatedAt = now();
      case_.version++;
      await repo.upsertOffboardingCase(case_);
      await upsertOffboardingExecuteJob({
        orgId: ctx.org.id,
        caseId: case_.id,
        employeeId: employee.id,
        effectiveEndDate: case_.effectiveEndDate,
      });
      if (dataMode() === "demo") commit();
      workforceAudit(ctx.org.id, ctx.user.id, "offboarding.scheduled", case_.id, case_.effectiveEndDate);
      revalidatePath("/employer/employees");
      revalidatePath("/employer/payroll/employees");
      revalidatePath(`/employer/payroll/employees/${employee.id}`);
      return { caseId: case_.id, status: "scheduled" as const };
    }

    const effects = planOffboardingExecuteEffects(case_.futureShiftsDisposition, case_.effectiveEndDate, new Date(), { retainOrgMembership: case_.retainOrgMembership });
    await applyOffboardingTermination({
      case_,
      employee,
      orgName: ctx.org.name,
      actorUserId: ctx.user.id,
      effects,
      at: now(),
    });
    if (dataMode() === "demo") commit();
    revalidatePath("/employer/employees");
    revalidatePath("/employer/payroll/employees");
    revalidatePath(`/employer/payroll/employees/${employee.id}`);
    return { caseId: case_.id, status: "executed" as const };
  });
}

/**
 * Demo-only fixture helper: removes the People card shell. Never deletes
 * timesheets or payslips. Unavailable outside APP_DATA_MODE=demo.
 */
export async function deleteEmployeeRecord(employeeId: string): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    if (dataMode() !== "demo") {
      throw new UserFacingError("Deleting employee records is only available in demo mode. End employment to keep history.");
    }
    const ctx = await requireEmployer("employees:offboard");
    const state = wf();
    const idx = (state.employees ?? []).findIndex((e) => e.id === employeeId && e.orgId === ctx.org.id);
    if (idx < 0) throw new UserFacingError("Employee not found.");
    const [removed] = state.employees!.splice(idx, 1);
    if (!removed) throw new UserFacingError("Employee not found.");
    // Detach onboarding/profile shells only — never purge historical time or pay.
    state.onboardingTasks = (state.onboardingTasks ?? []).filter((t) => t.employeeId !== employeeId);
    state.payrollProfiles = (state.payrollProfiles ?? []).filter((p) => p.employeeId !== employeeId);
    state.payrollHandoffs = (state.payrollHandoffs ?? []).filter((h) => h.employeeId !== employeeId);
    workforceAudit(ctx.org.id, ctx.user.id, "employee.deleted_demo_shell", employeeId, removed.fullName);
    commit();
    revalidatePath("/employer/employees");
    revalidatePath("/employer/payroll/employees");
  });
}

// ---------------------------------------------------------------- timesheets & pay runs
const timesheetInputSchema = z
  .object({
    employeeId: z.string().min(1).optional(),
    startsAt: z.string().refine((v) => !Number.isNaN(new Date(v).getTime()), "Invalid start time."),
    endsAt: z.string().refine((v) => !Number.isNaN(new Date(v).getTime()), "Invalid end time."),
    unpaidBreakMinutes: z.coerce.number().int().min(0).max(720).optional(),
    breaks: z
      .array(
        z.object({
          startsAt: z.string().refine((v) => !Number.isNaN(new Date(v).getTime()), "Invalid break start."),
          endsAt: z.string().refine((v) => !Number.isNaN(new Date(v).getTime()), "Invalid break end."),
          paid: z.boolean().default(false),
        }),
      )
      .max(8)
      .optional(),
  })
  .superRefine((v, ctx) => {
    const start = new Date(v.startsAt).getTime(),
      end = new Date(v.endsAt).getTime();
    if (end <= start) ctx.addIssue({ code: "custom", message: "Timesheet end must be after start.", path: ["endsAt"] });
    if (end - start > 24 * 3600_000) ctx.addIssue({ code: "custom", message: "Timesheet cannot exceed 24 hours.", path: ["endsAt"] });
    for (const b of v.breaks ?? []) {
      if (new Date(b.endsAt) <= new Date(b.startsAt)) ctx.addIssue({ code: "custom", message: "Break end must be after break start.", path: ["breaks"] });
      if (new Date(b.startsAt).getTime() < start || new Date(b.endsAt).getTime() > end) ctx.addIssue({ code: "custom", message: "Breaks must sit inside the shift.", path: ["breaks"] });
    }
  });

export async function createTimesheet(input: {
  employeeId?: string;
  startsAt: string;
  endsAt: string;
  unpaidBreakMinutes?: number;
  breaks?: { startsAt: string; endsAt: string; paid?: boolean }[];
  correctsTimesheetId?: string;
}): Promise<ActionResult<{ timesheetId: string }>> {
  return run(async () => {
    const parsed = timesheetInputSchema.safeParse(input);
    if (!parsed.success) throw new UserFacingError(parsed.error.issues[0]?.message ?? "Check the timesheet details.");
    const v = parsed.data;
    const session = await getSessionUser();
    if (!session) throw new UserFacingError("Sign in required.");
    const state = wf();
    const employee = v.employeeId ? state.employees!.find((e) => e.id === v.employeeId) : state.employees!.find((e) => e.userId === session.user.id);
    if (!employee) throw new UserFacingError("Employee record not found.");
    const isSelf = employee.userId === session.user.id;
    if (!isSelf) {
      // Dedicated permission + organisation scope: a manager in org A can
      // never create or mutate org B time.
      const ctx = await requireEmployer("timesheets:create");
      if (employee.orgId !== ctx.org.id) throw new UserFacingError("That employee belongs to a different organisation.");
    }
    const startMs = new Date(v.startsAt).getTime(),
      endMs = new Date(v.endsAt).getTime();
    const breakMinutes = (v.breaks ?? []).filter((b) => !b.paid).reduce((a, b) => a + (new Date(b.endsAt).getTime() - new Date(b.startsAt).getTime()) / 60_000, 0);
    const unpaid = breakMinutes > 0 ? breakMinutes : (v.unpaidBreakMinutes ?? 0);
    if (unpaid * 60_000 >= endMs - startMs) throw new UserFacingError("Unpaid break cannot cover the whole shift.");
    // Duplicates are rejected even after payroll consumption. The only path
    // over consumed work is a LINKED correction naming the original entry.
    if (input.correctsTimesheetId) {
      const original = state.timesheets!.find((t) => t.id === input.correctsTimesheetId);
      if (!original || original.employeeId !== employee.id || original.orgId !== employee.orgId) throw new UserFacingError("The entry being corrected was not found for this employee.");
    }
    const overlap = state.timesheets!.some(
      (t) => t.employeeId === employee.id && t.status !== "returned" && t.id !== input.correctsTimesheetId && new Date(t.startsAt).getTime() < endMs && startMs < new Date(t.endsAt).getTime(),
    );
    if (overlap) throw new UserFacingError("This overlaps an existing timesheet entry. If the earlier entry is wrong, submit a correction linked to it instead of a new copy of the same work.");
    // Workplace timezone comes from the shift/organisation, never hardcoded.
    const rosterShift = (state.shiftAssignments ?? []).find((a) => a.employeeId === employee.id && a.status === "confirmed" && new Date(a.startsAt).getTime() === startMs);
    const demand = rosterShift ? state.shiftDemands!.find((d) => d.id === rosterShift.shiftId) : undefined;
    const timezone = demand?.timezone ?? state.organisations?.find((o) => o.id === employee.orgId)?.settings?.timezone ?? "Australia/Sydney";
    // A blank break uses the confirmed ordinary MA000004 table. A break the person typed is kept.
    let awardUnpaid = 0;
    if (breakMinutes === 0 && (v.unpaidBreakMinutes ?? 0) === 0) {
      const { confirmationOnDate } = await import("@/lib/workforce/pay-rate");
      const { payableFromWorkedMinutes, workplaceIndustryForOrg } = await import("@/lib/workforce/award-breaks");
      const onDate = zonedParts(v.startsAt, timezone).date;
      const applied = confirmationOnDate(employee.instrumentConfirmation, employee.classificationChanges, onDate);
      const workplace = workplaceIndustryForOrg(state.organisations?.find((o) => o.id === employee.orgId));
      const plan = payableFromWorkedMinutes({
        workedMinutes: Math.round((endMs - startMs) / 60_000),
        confirmation: applied.confirmation,
        onDate,
        workplaceIndustry: workplace.industry,
        unpaidMealMinutes: workplace.unpaidMealMinutes,
      });
      if (plan.applied && plan.unpaidMinutes > 0) {
        if (plan.unpaidMinutes * 60_000 >= endMs - startMs) {
          throw new UserFacingError("Unpaid break cannot cover the whole shift.");
        }
        awardUnpaid = plan.unpaidMinutes;
      }
    }
    // Block manual overlap with an active roster-sourced sheet for the same work —
    // roster is the system of record; use a linked correction if hours must change.
    const rosterLocked = state.timesheets!.some(
      (t) =>
        t.employeeId === employee.id && t.source === "roster" && t.status !== "returned" && !t.consumedByPayRunId && new Date(t.startsAt).getTime() < endMs && startMs < new Date(t.endsAt).getTime(),
    );
    if (rosterLocked && !input.correctsTimesheetId) {
      throw new UserFacingError("These hours are already on payroll from the confirmed roster. Ask a manager to change the roster (or submit a linked correction) instead of re-entering time.");
    }
    const ts: Timesheet = {
      id: newId("tsh"),
      orgId: employee.orgId,
      employeeId: employee.id,
      shiftId: rosterShift?.shiftId,
      source: "manual",
      workplaceLabel: demand?.workplaceLabel ?? employee.roleTitle,
      roleTitle: employee.roleTitle,
      timezone,
      startsAt: v.startsAt,
      endsAt: v.endsAt,
      // Minutes-only input is stored as a total; a break position is never invented.
      breaks: (v.breaks ?? []).map((b) => ({ startsAt: b.startsAt, endsAt: b.endsAt, paid: b.paid })),
      unpaidBreakMinutes: breakMinutes > 0 ? undefined : v.unpaidBreakMinutes || awardUnpaid || undefined,
      correctsTimesheetId: input.correctsTimesheetId,
      unrostered: !rosterShift,
      status: "submitted",
      revision: 1,
      submittedBy: session.user.id,
      version: 1,
      createdAt: now(),
      updatedAt: now(),
    };
    state.timesheets!.unshift(ts);
    workforceAudit(employee.orgId, session.user.id, "timesheet.submitted", ts.id, `${employee.fullName}${ts.unrostered ? " (unrostered — needs review)" : ""}`);
    if (isSelf) {
      notifyOrgMembers(
        employee.orgId,
        {
          kind: "payroll",
          section: "workplace",
          title: `Timesheet submitted: ${employee.fullName}`,
          body: `${ts.workplaceLabel} · ${ts.startsAt.slice(0, 10)}${ts.unrostered ? " · unrostered — needs review" : ""}`,
          href: employerTimesheetsHref({ employeeId: employee.id, timesheetId: ts.id, week: weekMondayParam(ts.startsAt) }),
          actionRequired: true,
        },
        { exceptUserId: session.user.id },
      );
    }
    commit();
    revalidatePath("/employer/timesheets");
    revalidatePath("/employer/payroll/timesheets");
    revalidatePath("/candidate/employee");
    return { timesheetId: ts.id };
  });
}

export async function decideTimesheet(timesheetId: string, approve: boolean, reason = ""): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const ctx = await requireEmployer("timesheets:approve");
    const state = wf();
    const ts = state.timesheets!.find((t) => t.id === timesheetId && t.orgId === ctx.org.id);
    if (!ts) throw new UserFacingError("Timesheet not found.");
    if (ts.submittedBy === ctx.user.id) throw new UserFacingError("You cannot approve your own timesheet.");
    if (ts.status !== "submitted") throw new UserFacingError("Only a submitted timesheet can be decided.");
    ts.status = approve ? "approved" : "returned";
    ts.approvedBy = ctx.user.id;
    if (!approve) ts.returnReason = reason || "Needs correction";
    ts.revision++;
    ts.version++;
    ts.updatedAt = now();
    // A decided timesheet that fed a draft run invalidates that draft.
    if (ts.reservedByPayRunId) {
      const runRec = state.payRuns!.find((p) => p.id === ts.reservedByPayRunId);
      if (runRec && runRec.status === "calculated") runRec.status = "needs_recalculation";
      ts.reservedByPayRunId = undefined;
    }
    workforceAudit(ctx.org.id, ctx.user.id, approve ? "timesheet.approved" : "timesheet.returned", ts.id, ts.returnReason ?? "");
    const emp = findEmployee(ctx.org.id, ts.employeeId);
    if (emp) {
      notifyEmployee(emp, {
        kind: "payroll",
        title: approve ? "Timesheet approved" : "Timesheet returned",
        body: approve ? `${ts.workplaceLabel} · ${ts.startsAt.slice(0, 10)} was approved.` : `${ts.returnReason ?? "Needs correction"} · ${ts.workplaceLabel}`,
        href: employeeTimesheetsHref({ employment: emp.id, timesheetId: ts.id, week: weekMondayParam(ts.startsAt) }),
        section: "my_job",
      });
    }
    commit();
    revalidatePath("/employer/timesheets");
    revalidatePath("/employer/payroll/timesheets");
    revalidatePath("/candidate/employee");
  });
}

const weeklyGridSchema = z.object({
  employeeId: z.string().min(1),
  monday: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  approve: z.boolean().optional(),
  /** Audited owner exception: create+approve in one step (otherwise self-approval is blocked). */
  sameApproverException: z.boolean().optional(),
  lines: z
    .array(
      z.object({
        earningsRate: z.string().trim().min(1).max(80),
        days: z.array(z.number().min(0).max(24)).length(7),
      }),
    )
    .max(20),
});

function weeklyHoursFingerprint(lines: { earningsRate: string; days: number[] }[]): string {
  return lines
    .map((l) => `${l.earningsRate}:${l.days.map((h) => h.toFixed(2)).join(",")}`)
    .sort()
    .join("|");
}

/**
 * Persist a Xero-style weekly timesheet grid: one timesheet row per (rate × day)
 * with hours > 0. Replaces replaceable manual entries for that employee-week only.
 * Roster / attendance / locked pay-run sheets are never duplicated or rewritten.
 *
 * Hours-only cells are stored from local midnight for the stated duration (not a
 * fabricated 09:00 clock-in). Spans that cannot fit in one calendar day must use
 * the detailed timesheet editor.
 */
export async function saveWeeklyTimesheet(input: z.infer<typeof weeklyGridSchema>): Promise<ActionResult<{ count: number; unchanged?: boolean }>> {
  return run(async () => {
    const parsed = weeklyGridSchema.safeParse(input);
    if (!parsed.success) throw new UserFacingError(parsed.error.issues[0]?.message ?? "Check the timesheet.");
    const v = parsed.data;
    const wantsApprove = Boolean(v.approve);

    // Create/edit uses timesheets:create; approval is a separate permission.
    const ctx = await requireEmployer(wantsApprove ? "timesheets:approve" : "timesheets:create");
    if (wantsApprove && !ctx.can("timesheets:approve")) {
      throw new AuthorizationError("Your access doesn't include permission: timesheets:approve");
    }
    if (!wantsApprove && !ctx.can("timesheets:create")) {
      throw new AuthorizationError("Your access doesn't include permission: timesheets:create");
    }

    const state = wf();
    const employee = findEmployee(ctx.org.id, v.employeeId);
    if (!employee) throw new UserFacingError("Employee not found.");
    if (employee.orgId !== ctx.org.id) throw new UserFacingError("That employee belongs to a different organisation.");
    if (employee.status === "pending") throw new UserFacingError("Pending employees cannot have timesheets yet.");
    if (employee.status === "ended" || employee.status === "inactive") {
      // Former staff may still finalise the period they worked.
      if (!employee.endDate || employee.endDate < v.monday) {
        throw new UserFacingError("This employment ended before the selected week.");
      }
    }

    // Times are entered in the person's workplace time zone.
    const homePlace = (ctx.org.workplaces ?? []).find((w) => employee.workplaceIds.includes(w.id));
    const tz = homePlace?.timezone || ctx.org.settings.timezone || "Australia/Sydney";
    const { zonedTimeToUtc } = await import("@/lib/workforce/intervals");
    const sundayDate = (() => {
      const d = new Date(`${v.monday}T12:00:00.000Z`);
      d.setUTCDate(d.getUTCDate() + 6);
      return d.toISOString().slice(0, 10);
    })();

    const desired = v.lines
      .map((l) => ({ earningsRate: l.earningsRate.trim(), days: l.days.map((h) => Math.round(h * 100) / 100) }))
      .filter((l) => l.earningsRate && l.days.some((h) => h > 0));

    for (const line of desired) {
      for (let i = 0; i < 7; i++) {
        const hours = line.days[i] ?? 0;
        if (hours <= 0) continue;
        if (hours > 24) throw new UserFacingError("A day cannot exceed 24 hours.");
        // Aggregate hours must fit one local calendar day without inventing overnight clock times.
        if (Math.round(hours * 60) >= 24 * 60) {
          throw new UserFacingError(
            "Overnight or 24-hour work cannot be entered as a weekly total. Open the detailed timesheet editor for that day.",
          );
        }
      }
    }

    const existingManual = (state.timesheets ?? []).filter((t) => {
      if (t.orgId !== ctx.org.id || t.employeeId !== employee.id) return false;
      if (t.consumedByPayRunId || t.reservedByPayRunId) return false;
      if (t.source === "roster" || t.source === "attendance") return false;
      const localDay = zonedParts(t.startsAt, t.timezone || tz).date;
      return localDay >= v.monday && localDay <= sundayDate;
    });

    // Idempotent no-op when the replaceable manual week already matches.
    const existingLines = new Map<string, number[]>();
    for (const t of existingManual) {
      const rate = t.earningsRate || "Ordinary hours";
      const days = existingLines.get(rate) ?? [0, 0, 0, 0, 0, 0, 0];
      const localDay = zonedParts(t.startsAt, t.timezone || tz).date;
      const idx = Math.round((new Date(`${localDay}T12:00:00.000Z`).getTime() - new Date(`${v.monday}T12:00:00.000Z`).getTime()) / 86_400_000);
      if (idx < 0 || idx > 6) continue;
      // Fingerprint the hours at work, not payable hours. The unpaid meal is derived from that span.
      const mins = Math.max(0, Math.round((new Date(t.endsAt).getTime() - new Date(t.startsAt).getTime()) / 60_000));
      days[idx] = Math.round((days[idx]! + mins / 60) * 100) / 100;
      existingLines.set(rate, days);
    }
    const existingFingerprint = weeklyHoursFingerprint(
      [...existingLines.entries()].map(([earningsRate, days]) => ({ earningsRate, days })),
    );
    const desiredFingerprint = weeklyHoursFingerprint(desired);
    const ownerException = Boolean(ctx.access.isOwner && v.sameApproverException);

    if (existingFingerprint === desiredFingerprint && !wantsApprove) {
      return { count: existingManual.length, unchanged: true };
    }
    if (existingFingerprint === desiredFingerprint && wantsApprove) {
      const approvable = existingManual.filter((t) => t.status === "submitted");
      if (!approvable.length) {
        return { count: 0, unchanged: true };
      }
      const selfSubmitted = approvable.filter((t) => t.submittedBy === ctx.user.id);
      const others = approvable.filter((t) => t.submittedBy !== ctx.user.id);
      if (selfSubmitted.length && !others.length && !ownerException) {
        throw new UserFacingError(
          "You cannot approve your own timesheet. Ask another approver, or use the audited owner exception.",
        );
      }
      if (selfSubmitted.length && !ownerException) {
        throw new UserFacingError(
          "This week includes hours you submitted. Another approver must decide, or use the audited owner exception.",
        );
      }
      let flipped = 0;
      for (const t of approvable) {
        if (t.submittedBy === ctx.user.id && !ownerException) continue;
        t.status = "approved";
        t.approvedBy = ctx.user.id;
        t.updatedAt = now();
        flipped++;
      }
      workforceAudit(
        ctx.org.id,
        ctx.user.id,
        "timesheet.week_approved",
        employee.id,
        `${v.monday} · ${flipped} rows${ownerException ? " · owner exception" : ""}`,
      );
      commit();
      revalidatePath("/employer/payroll/timesheets");
      revalidatePath(`/employer/payroll/timesheets/${employee.id}`);
      revalidatePath("/candidate/employee");
      return { count: flipped, unchanged: true };
    }

    // Rewriting hours and approving in one step is only allowed via owner exception.
    if (wantsApprove && !ownerException) {
      throw new UserFacingError(
        "Save the week first, then approve — or use the audited owner exception to approve in one step.",
      );
    }

    // Refuse to replace locked / paid rows through this path.
    const locked = (state.timesheets ?? []).some((t) => {
      if (t.orgId !== ctx.org.id || t.employeeId !== employee.id) return false;
      if (!(t.consumedByPayRunId || t.reservedByPayRunId)) return false;
      const localDay = zonedParts(t.startsAt, t.timezone || tz).date;
      return localDay >= v.monday && localDay <= sundayDate;
    });
    if (locked && desiredFingerprint !== existingFingerprint) {
      throw new UserFacingError("This week includes hours already in a pay run. Use a linked correction instead of rewriting the week.");
    }

    // Drop only replaceable manual entries for this week (never roster/attendance/locked).
    const dropIds = new Set(existingManual.map((t) => t.id));
    state.timesheets = (state.timesheets ?? []).filter((t) => !dropIds.has(t.id));

    const status = wantsApprove ? ("approved" as const) : ("submitted" as const);
    const { confirmationOnDate } = await import("@/lib/workforce/pay-rate");
    const { payableFromWorkedMinutes, unpaidMinutesByLine, workplaceIndustryForOrg } = await import("@/lib/workforce/award-breaks");
    const workplace = workplaceIndustryForOrg(ctx.org);
    const dayDates = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(`${v.monday}T12:00:00.000Z`);
      d.setUTCDate(d.getUTCDate() + i);
      return d.toISOString().slice(0, 10);
    });
    // One break table for the day's total span, then the unpaid meal sits on the longest line.
    const unpaidByLine = desired.map(() => [0, 0, 0, 0, 0, 0, 0]);
    for (let i = 0; i < 7; i++) {
      const onDate = dayDates[i]!;
      const applied = confirmationOnDate(employee.instrumentConfirmation, employee.classificationChanges, onDate);
      const lineMinutes = desired.map((line) => Math.round(Math.max(0, line.days[i] ?? 0) * 60));
      const plan = payableFromWorkedMinutes({
        workedMinutes: lineMinutes.reduce((sum, mins) => sum + mins, 0),
        confirmation: applied.confirmation,
        onDate,
        workplaceIndustry: workplace.industry,
        unpaidMealMinutes: workplace.unpaidMealMinutes,
      });
      if (!plan.applied || plan.unpaidMinutes <= 0) continue;
      unpaidMinutesByLine(lineMinutes, plan.unpaidMinutes).forEach((mins, lineIdx) => {
        unpaidByLine[lineIdx]![i] = mins;
      });
    }
    let count = 0;
    for (let lineIdx = 0; lineIdx < desired.length; lineIdx++) {
      const line = desired[lineIdx]!;
      for (let i = 0; i < 7; i++) {
        const hours = line.days[i] ?? 0;
        if (hours <= 0) continue;
        const dayDate = dayDates[i]!;
        const unpaidMeal = unpaidByLine[lineIdx]?.[i] ?? 0;
        if (employee.startDate && dayDate < employee.startDate) {
          throw new UserFacingError(`Cannot enter time before employment start (${employee.startDate}).`);
        }
        if (employee.endDate && dayDate > employee.endDate) {
          throw new UserFacingError(`Cannot enter time after employment end (${employee.endDate}).`);
        }
        // Hours-only aggregate: local midnight → duration. Not a claimed clock-in time.
        const startMins = 0;
        const endMins = Math.round(hours * 60);
        const startsAt = zonedTimeToUtc(dayDate, startMins, tz).toISOString();
        const endsAt = zonedTimeToUtc(dayDate, endMins, tz).toISOString();
        // Do not stack manual hours on top of live roster/attendance for the same local day.
        const rosterOverlap = (state.timesheets ?? []).some((t) => {
          if (t.employeeId !== employee.id || t.orgId !== ctx.org.id) return false;
          if (t.source !== "roster" && t.source !== "attendance") return false;
          if (t.status === "returned") return false;
          return zonedParts(t.startsAt, t.timezone || tz).date === dayDate;
        });
        if (rosterOverlap) {
          throw new UserFacingError(
            `${dayDate} already has roster or attendance hours. Change the roster or open the detailed editor — do not re-enter the same day as a weekly total.`,
          );
        }
        const ts: Timesheet = {
          id: newId("tsh"),
          orgId: ctx.org.id,
          employeeId: employee.id,
          source: "manual",
          earningsRate: line.earningsRate,
          workplaceLabel: ctx.org.name,
          roleTitle: employee.roleTitle,
          timezone: tz,
          startsAt,
          endsAt,
          breaks: [],
          unpaidBreakMinutes: unpaidMeal > 0 ? unpaidMeal : undefined,
          unrostered: true,
          status,
          revision: 1,
          submittedBy: ctx.user.id,
          approvedBy: wantsApprove ? ctx.user.id : undefined,
          version: 1,
          createdAt: now(),
          updatedAt: now(),
        };
        state.timesheets!.unshift(ts);
        count++;
      }
    }
    workforceAudit(
      ctx.org.id,
      ctx.user.id,
      wantsApprove ? "timesheet.week_approved" : "timesheet.week_saved",
      employee.id,
      `${v.monday} · ${count} cells${wantsApprove && v.sameApproverException ? " · owner exception" : ""}`,
    );
    commit();
    revalidatePath("/employer/payroll/timesheets");
    revalidatePath(`/employer/payroll/timesheets/${employee.id}`);
    revalidatePath("/candidate/employee");
    return { count };
  });
}

function releaseRunReservations(state: ReturnType<typeof wf>, runId: string) {
  for (const t of state.timesheets!)
    if (t.reservedByPayRunId === runId) {
      t.reservedByPayRunId = undefined;
      t.updatedAt = now();
    }
}

const unpaidMinutes = (t: Timesheet) =>
  t.unpaidBreakMinutes ?? t.breaks.filter((b) => !b.paid).reduce((acc, b) => acc + Math.round((new Date(b.endsAt).getTime() - new Date(b.startsAt).getTime()) / 60_000), 0);

function employmentCategoryFor(employee: Employee | undefined): PayEmploymentCategory {
  const arrangement = employee ? resolvePayArrangement(employee) : undefined;
  if (isSalariedArrangement(arrangement)) return "salaried_weekly";
  const types = employee?.employmentTypes ?? [];
  if (types.includes("casual")) return "casual";
  if (types.includes("part_time")) return "part_time";
  if (types.includes("full_time")) return "full_time";
  return "part_time";
}

function employeeActiveInPeriod(employee: Employee, periodStart: string, periodEnd: string): boolean {
  if (employee.status === "ended" || employee.status === "inactive") {
    if (!employee.endDate) return false;
    if (employee.endDate < periodStart) return false;
  }
  if (employee.status === "pending" || employee.status === "onboarding") return false;
  if (employee.startDate && employee.startDate > periodEnd) return false;
  return employee.status === "active" || (employee.status === "ended" && !!employee.endDate && employee.endDate >= periodStart);
}

function holidayPayslipLines(
  profile: { includeHolidaysInPayslips?: boolean; holidayGroup?: string } | undefined,
  periodStart: string,
  periodEnd: string,
) {
  if (!profile?.includeHolidaysInPayslips || !profile.holidayGroup) return [];
  return holidaysForGroup(profile.holidayGroup as HolidayGroup)
    .filter((holiday) => holiday.date >= periodStart && holiday.date <= periodEnd)
    .map((holiday) => ({
      code: `holiday_${holiday.id}`,
      label: `Public holiday — ${holiday.name}`,
      kind: "leave" as const,
      amountCents: 0,
    }));
}

function superWithWageLabel(profile?: { superFundLabel?: string; superMembershipNumber?: string }): string {
  const fund = profile?.superFundLabel?.trim();
  const member = profile?.superMembershipNumber?.replace(/\s/g, "") ?? "";
  const membership = member.length >= 4 ? ` · membership ••••${member.slice(-4)}` : "";
  if (fund && member) return `Super guarantee to ${fund}${membership} — included with this wage`;
  if (fund) return `Super guarantee to ${fund} — included with this wage. Add the membership number on the employee.`;
  return "Super guarantee included with this wage. Choose a super fund and membership number on the employee.";
}

/**
 * Prepare a draft pay run for ONE selected schedule/period/payday. Inputs are
 * RESERVED, not consumed; cancellation or recalculation releases them. Only
 * finalisation consumes. Provisional packs may be selected but the pay run stays
 * synthetic until pack.status === "reviewed".
 */
export async function createSyntheticPayRun(
  input: { payScheduleId?: string; periodStart?: string; periodEnd?: string; payDate?: string; employeeIds?: string[]; replaceRunId?: string; rulePackId?: string; unscheduled?: boolean } = {},
): Promise<ActionResult<{ payRunId: string }>> {
  return run(async () => {
    const ctx = await requireEmployer("payroll:calculate");
    await requireUnlocked(ctx);
    const state = wf();
    const schedule = input.payScheduleId
      ? state.paySchedules!.find((s) => s.id === input.payScheduleId && s.orgId === ctx.org.id)
      : input.unscheduled
        ? undefined
        : state.paySchedules!.find((s) => s.orgId === ctx.org.id);
    if (input.payScheduleId && !schedule) throw new UserFacingError("Pay schedule not found in this organisation.");
    const periodStart = input.periodStart ?? now().slice(0, 10);
    const periodEnd = input.periodEnd ?? periodStart;
    const payDate = input.payDate ?? periodEnd;
    const packId = input.rulePackId ?? SYNTHETIC_RULE_PACK.id;
    let pack;
    try {
      pack = resolveRulePack({ packId, asOfDate: periodStart });
      resolveRulePack({ packId, asOfDate: periodEnd });
    } catch (e) {
      if (e instanceof UnsupportedPayrollCase) throw new UserFacingError(e.message);
      throw e;
    }
    if (!selectablePayRunPacks().some((p) => p.id === pack.id)) {
      throw new UserFacingError(`Rule pack “${pack.id}” is not selectable for pay runs.`);
    }
    const { loadManageWorkspace } = await import("@/server/queries/manage-workspace");
    const { payrollEmployeesForScope } = await import("@/lib/workforce/manage-workspace");
    const manage = await loadManageWorkspace(ctx.org);
    const payrollPeople = payrollEmployeesForScope(
      (state.employees ?? []).filter((employee) => employee.orgId === ctx.org.id),
      manage.payrollScope,
      manage.workplace?.id,
    );
    const payrollIds = new Set(payrollPeople.map((employee) => employee.id));
    const approved = state.timesheets!.filter((t) => {
      if (t.orgId !== ctx.org.id || t.status !== "approved" || t.consumedByPayRunId) return false;
      // A run being recalculated may reclaim its OWN reserved inputs; nobody else's.
      if (t.reservedByPayRunId && t.reservedByPayRunId !== input.replaceRunId) return false;
      if (input.employeeIds?.length && !input.employeeIds.includes(t.employeeId)) return false;
      if (manage.payrollScope === "workspace" && !payrollIds.has(t.employeeId)) return false;
      // Period membership is by the WORK DATE in the timesheet's timezone, never the UTC date.
      const workDate = zonedParts(t.startsAt, t.timezone).date;
      return workDate >= periodStart && workDate <= periodEnd;
    });
    const byEmployee = new Map<string, typeof approved>();
    for (const t of approved) byEmployee.set(t.employeeId, [...(byEmployee.get(t.employeeId) ?? []), t]);

    // Salaried eligibility comes from employment + explicit payArrangement — not from timesheets.
    // Repo active employees are the source of truth for the org payroll roster.
    const exclusions: { employeeId: string; fullName: string; reason: string }[] = [];
    const orgEmployees = (await getWorkforceRepo().listActiveEmployeesForPayroll(ctx.org.id)).filter(
      (employee) => manage.payrollScope !== "workspace" || payrollIds.has(employee.id),
    );
    for (const emp of orgEmployees) {
      if (input.employeeIds?.length && !input.employeeIds.includes(emp.id)) continue;
      if (byEmployee.has(emp.id)) continue;
      const arrangement = resolvePayArrangement(emp);
      if (!isSalariedArrangement(arrangement)) {
        if (arrangement === "hourly" || emp.hourlyRateCents != null) {
          exclusions.push({
            employeeId: emp.id,
            fullName: emp.fullName,
            reason: "Hourly employee has no approved, unreserved timesheet in this period.",
          });
        }
        continue;
      }
      if (!employeeActiveInPeriod(emp, periodStart, periodEnd)) {
        exclusions.push({
          employeeId: emp.id,
          fullName: emp.fullName,
          reason: `Salaried employee is not active for ${periodStart}–${periodEnd} (status ${emp.status}).`,
        });
        continue;
      }
      byEmployee.set(emp.id, []);
    }

    if (!byEmployee.size) {
      const detail = exclusions.length
        ? ` Exclusions: ${exclusions
            .slice(0, 5)
            .map((e) => `${e.fullName} — ${e.reason}`)
            .join("; ")}`
        : "";
      throw new UserFacingError(`No payable employees for this period. Include approved timesheets for hourly staff or set payArrangement=salaried for salaried staff.${detail}`);
    }

    const runId = newId("pay");
    const linesByEmployee: {
      employeeId: string;
      lines: { code: string; label: string; kind: "earning" | "deduction" | "tax" | "super" | "leave"; minutes?: number; amountCents: number }[];
      grossCents: number;
      taxCents: number;
      superCents: number;
      netCents: number;
    }[] = [];
    for (const [employeeId, sheets] of [...byEmployee.entries()]) {
      const employee = state.employees!.find((e) => e.id === employeeId);
      const category = employmentCategoryFor(employee);
      if (category !== "salaried_weekly" && sheets.length === 0) {
        exclusions.push({
          employeeId,
          fullName: employee?.fullName ?? employeeId,
          reason: "Hourly/casual employees require approved timesheets.",
        });
        continue;
      }
      try {
        const arrangement = employee ? resolvePayArrangement(employee) : undefined;
        if (arrangement === "salary_and_overtime") {
          throw new UnsupportedPayrollCase(`${employee?.fullName ?? employeeId}: salary_and_overtime is not supported at launch — set payArrangement to salaried or hourly.`);
        }
        if (category === "salaried_weekly" && !schedule) {
          throw new UnsupportedPayrollCase(`${employee?.fullName ?? employeeId}: salaried employees require an assigned pay schedule for period calculation.`);
        }
        const calc = calculatePayWithPack(
          sheets.map((s) => ({ startsAt: s.startsAt, endsAt: s.endsAt, unpaidBreakMinutes: unpaidMinutes(s), timezone: s.timezone })),
          pack,
          {
            employmentCategory: category,
            hourlyRateCents: employee?.hourlyRateCents ?? pack.baseHourlyCents,
            salaryCentsWeekly: employee?.salaryCentsWeekly,
            payFrequency: schedule?.frequency,
            periodStart,
            periodEnd,
            commenceDate: employee?.startDate,
            terminateDate: employee?.endDate,
            // Rejected above when requested; never silently calculate overtime-on-salary.
            salaryAndOvertimeRequested: false,
          },
        );
        const payrollProfile = state.payrollProfiles!.find((p) => p.employeeId === employeeId && p.orgId === ctx.org.id);
        const holidayLines = holidayPayslipLines(payrollProfile, periodStart, periodEnd);
        linesByEmployee.push({
          employeeId,
          lines: [
            ...calc.lines.map((item) => {
              if (item.kind === "super") return { ...item, label: superWithWageLabel(payrollProfile) };
              if (item.kind === "tax") return { ...item, label: taxWithholdingLabel(payrollProfile) };
              return item;
            }),
            ...holidayLines,
          ],
          grossCents: calc.grossCents,
          taxCents: calc.taxCents,
          superCents: calc.superCents,
          netCents: calc.netCents,
        });
      } catch (e) {
        if (e instanceof UnsupportedPayrollCase) throw new UserFacingError(e.message);
        throw e;
      }
    }
    if (!linesByEmployee.length) {
      throw new UserFacingError("No payable employees remained after eligibility checks.");
    }
    const totals = linesByEmployee.reduce(
      (a, l) => ({ grossCents: a.grossCents + l.grossCents, taxCents: a.taxCents + l.taxCents, superCents: a.superCents + l.superCents, netCents: a.netCents + l.netCents }),
      { grossCents: 0, taxCents: 0, superCents: 0, netCents: 0 },
    );
    // Snapshot every calculation-relevant input: a changed rate, classification,
    // rule, profile or timesheet changes the fingerprint and invalidates approval.
    const inputFingerprints: Record<string, string> = {};
    for (const line of linesByEmployee) {
      const emp = state.employees!.find((e) => e.id === line.employeeId)!;
      inputFingerprints[line.employeeId] = readinessFor(state, emp).fingerprint;
    }
    const synthetic = packForcesSyntheticPayRun(pack.status);
    state.payRuns!.unshift({
      id: runId,
      orgId: ctx.org.id,
      workplaceId: manage.payrollScope === "workspace" ? manage.workplace?.id : undefined,
      payScheduleId: schedule?.id,
      unscheduled: input.unscheduled || undefined,
      periodStartsAt: `${periodStart}T00:00:00.000Z`,
      periodEndsAt: `${periodEnd}T23:59:59.999Z`,
      payDate,
      status: "calculated",
      synthetic,
      rulePackId: pack.id,
      inputSnapshot: approved.map((t) => ({ timesheetId: t.id, revision: t.revision })),
      inputFingerprints,
      linesByEmployee,
      totals,
      createdBy: ctx.user.id,
      version: 1,
      createdAt: now(),
      updatedAt: now(),
    });
    for (const t of approved) {
      t.reservedByPayRunId = runId;
      t.updatedAt = now();
    }
    const salariedCount = linesByEmployee.filter((l) => (byEmployee.get(l.employeeId)?.length ?? 0) === 0).length;
    workforceAudit(
      ctx.org.id,
      ctx.user.id,
      "payrun.prepared_synthetic",
      runId,
      `pack ${pack.id} period ${periodStart}..${periodEnd} net ${totals.netCents} cents (reserved, not consumed; synthetic=${synthetic}; salariedWithoutTimesheets=${salariedCount}; exclusions=${exclusions.length})`,
    );
    notifyOrgMembers(
      ctx.org.id,
      {
        kind: "payroll",
        section: "workplace",
        title: "Pay run prepared (demo)",
        body: `Period ${periodStart} – ${periodEnd} · net $${(totals.netCents / 100).toFixed(2)} · not paid until a provider confirms payment`,
        href: employerPayRunHref({ payRunId: runId }),
        actionRequired: true,
      },
      {
        exceptUserId: ctx.user.id,
        requirePermission: "payroll:view",
        redactedBody: `Period ${periodStart} – ${periodEnd} · pay run prepared · not paid until a provider confirms payment`,
      },
    );
    commit();
    revalidatePath("/employer/payroll");
    return { payRunId: runId };
  });
}

export async function cancelPayRun(payRunId: string): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const ctx = await requireEmployer("payroll:calculate");
    const state = wf();
    const runRec = state.payRuns!.find((p) => p.id === payRunId && p.orgId === ctx.org.id);
    if (!runRec) throw new UserFacingError("Pay run not found.");
    if (runRec.status === "finalised") throw new UserFacingError("A finalised pay run cannot be cancelled; record a reversal or adjustment instead.");
    releaseRunReservations(state, payRunId);
    runRec.status = "cancelled";
    runRec.version++;
    runRec.updatedAt = now();
    workforceAudit(ctx.org.id, ctx.user.id, "payrun.cancelled_reservations_released", payRunId, "");
    commit();
    revalidatePath("/employer/payroll");
  });
}

export async function recalculatePayRun(payRunId: string): Promise<ActionResult<{ payRunId: string }>> {
  return run(async () => {
    // Authorise FIRST (permission + sensitive unlock). A failed or expired
    // unlock leaves the original draft and its reservations fully intact.
    const ctx = await requireEmployer("payroll:calculate");
    await requireUnlocked(ctx);
    const state = wf();
    const runRec = state.payRuns!.find((p) => p.id === payRunId && p.orgId === ctx.org.id);
    if (!runRec) throw new UserFacingError("Pay run not found.");
    if (runRec.status === "finalised") throw new UserFacingError("A finalised pay run is immutable. Record a reversal or adjustment instead.");
    const employeeIds = [...new Set(runRec.linesByEmployee.map((l) => l.employeeId))];
    const period = {
      payScheduleId: runRec.payScheduleId,
      periodStart: runRec.periodStartsAt.slice(0, 10),
      periodEnd: runRec.periodEndsAt.slice(0, 10),
      payDate: runRec.payDate,
      employeeIds,
      replaceRunId: payRunId,
      rulePackId: runRec.rulePackId,
    };
    // Prepare and validate the replacement BEFORE releasing/cancelling the
    // original. (Production adapter must wrap this in one DB transaction.)
    const r = await createSyntheticPayRun(period);
    if (!r.ok || !r.data) throw new UserFacingError(r.ok ? "Recalculation failed — the original draft is unchanged." : `${r.error} The original draft is unchanged.`);
    // Replacement succeeded and now holds the reservations: retire the original.
    const st = wf();
    const old = st.payRuns!.find((p) => p.id === payRunId)!;
    releaseRunReservations(st, payRunId); // no-op for transferred inputs; clears stragglers
    old.status = "cancelled";
    old.version++;
    old.updatedAt = now();
    workforceAudit(ctx.org.id, ctx.user.id, "payrun.recalculated", payRunId, `replaced by ${r.data.payRunId}`);
    commit();
    return r.data;
  });
}

export async function approvePayRun(payRunId: string): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const ctx = await requireEmployer("payroll:approve");
    await requireUnlocked(ctx);
    const state = wf();
    const runRec = state.payRuns!.find((p) => p.id === payRunId && p.orgId === ctx.org.id);
    if (!runRec) throw new UserFacingError("Pay run not found.");
    if (runRec.createdBy === ctx.user.id) throw new UserFacingError("A different approver must approve this pay run. There is no silent owner bypass.");
    if (runRec.status !== "calculated") throw new UserFacingError("Only a prepared (calculated) draft can be approved and finalised.");
    // Revalidate the locked input snapshot: any changed input invalidates approval.
    for (const snap of runRec.inputSnapshot) {
      const t = state.timesheets!.find((x) => x.id === snap.timesheetId);
      if (!t || t.status !== "approved" || t.revision !== snap.revision || t.reservedByPayRunId !== runRec.id) {
        runRec.status = "needs_recalculation";
        commit();
        throw new UserFacingError("Payroll inputs changed since this run was prepared. Recalculate before approving — stale numbers are never finalised silently.");
      }
    }
    // Rate/classification/rule/profile changes invalidate via fingerprint.
    for (const [employeeId, fp] of Object.entries(runRec.inputFingerprints ?? {})) {
      const emp = state.employees!.find((e) => e.id === employeeId);
      if (!emp || readinessFor(state, emp).fingerprint !== fp) {
        runRec.status = "needs_recalculation";
        commit();
        throw new UserFacingError("Employment terms, rates or payroll profile changed since this run was prepared. Recalculate before approving.");
      }
    }
    runRec.status = "finalised";
    runRec.approvedBy = ctx.user.id;
    runRec.version++;
    runRec.updatedAt = now();
    // Consumption happens only now, at finalisation.
    for (const snap of runRec.inputSnapshot) {
      const t = state.timesheets!.find((x) => x.id === snap.timesheetId);
      if (t) {
        t.consumedByPayRunId = runRec.id;
        t.reservedByPayRunId = undefined;
        t.updatedAt = now();
      }
    }
    for (const l of runRec.linesByEmployee) {
      if (!state.payslips!.some((p) => p.payRunId === runRec.id && p.employeeId === l.employeeId)) {
        state.payslips!.push({
          id: newId("slp"),
          orgId: ctx.org.id,
          payRunId: runRec.id,
          employeeId: l.employeeId,
          synthetic: runRec.synthetic,
          lines: l.lines,
          grossCents: l.grossCents,
          taxCents: l.taxCents,
          superCents: l.superCents,
          netCents: l.netCents,
          createdAt: now(),
        });
      }
      const emp = findEmployee(ctx.org.id, l.employeeId);
      if (emp) {
        notifyEmployee(emp, {
          kind: "payroll",
          title: "Payslip ready (demo — not paid)",
          body: `Pay date ${runRec.payDate} · net $${(l.netCents / 100).toFixed(2)}. Finalising a demo run is not a bank payment.`,
          href: employeeJobHref({ employment: emp.id, view: "employment" }),
          section: "my_job",
        });
      }
    }
    workforceAudit(ctx.org.id, ctx.user.id, "payrun.finalised", runRec.id, runRec.synthetic ? "synthetic" : "live");
    notifyOrgMembers(
      ctx.org.id,
      {
        kind: "payroll",
        section: "workplace",
        title: "Pay run finalised (demo)",
        body: `Pay date ${runRec.payDate} · net $${(runRec.totals.netCents / 100).toFixed(2)} · payslips issued. Not marked paid without a provider payment confirmation.`,
        href: employerPayRunHref({ payRunId: runRec.id }),
      },
      {
        exceptUserId: ctx.user.id,
        requirePermission: "payroll:view",
        redactedBody: `Pay date ${runRec.payDate} · payslips issued. Not marked paid without a provider payment confirmation.`,
      },
    );
    commit();
    revalidatePath("/employer/payroll");
    revalidatePath("/candidate/employee");
  });
}

// ---------------------------------------------------------------- leave & extra hours
const leaveSchema = z
  .object({
    kind: z.enum(["annual", "sick", "carers", "unpaid", "other"]),
    startsAt: z.string().refine((v) => !Number.isNaN(new Date(v).getTime()), "Invalid start."),
    endsAt: z.string().refine((v) => !Number.isNaN(new Date(v).getTime()), "Invalid end."),
    note: z.string().max(500).optional(),
    reportedAbsence: z.boolean().optional(),
  })
  .superRefine((v, ctx) => {
    if (new Date(v.endsAt) <= new Date(v.startsAt)) ctx.addIssue({ code: "custom", message: "End must be after start.", path: ["endsAt"] });
  });

/** Employee requests leave or reports an unexpected absence for THEIR chosen employment. Paid hours can only come from the assigned remaining balance. */
export async function requestLeave(input: {
  employmentId?: string;
  kind: "annual" | "sick" | "carers" | "unpaid" | "other";
  startsAt: string;
  endsAt: string;
  note?: string;
  reportedAbsence?: boolean;
  hours?: number;
}): Promise<ActionResult<{ leaveId: string }>> {
  return run(async () => {
    const parsed = leaveSchema.safeParse(input);
    if (!parsed.success) throw new UserFacingError(parsed.error.issues[0]?.message ?? "Check the leave details.");
    const session = await getSessionUser();
    if (!session) throw new UserFacingError("Sign in required.");
    const state = wf();
    const { resolveEmployment } = await import("@/server/auth/employee");
    const employee = resolveEmployment(state, session.user.id, session.user.candidateId, input.employmentId);
    if (!employee) throw new UserFacingError("Choose which employment this leave belongs to.");
    if (employee.status === "ended") throw new UserFacingError("This employment has ended; new leave cannot be recorded against it.");
    const hours = paidLeaveHoursOrThrow(employee, parsed.data.kind, input.hours, { startsAt: parsed.data.startsAt, endsAt: parsed.data.endsAt });
    const id = newId("leave");
    employee.leave.push({
      id,
      employeeId: employee.id,
      kind: parsed.data.kind,
      startsAt: parsed.data.startsAt,
      endsAt: parsed.data.endsAt,
      status: "pending",
      note: parsed.data.note,
      reportedAbsence: parsed.data.reportedAbsence ?? (parsed.data.kind === "sick" || parsed.data.kind === "carers"),
      hours,
      createdAt: now(),
      updatedAt: now(),
    });
    employee.version++;
    employee.updatedAt = now();
    await recordWorkplaceAudit({
      orgId: employee.orgId,
      actorId: session.user.id,
      action: parsed.data.reportedAbsence ? "leave.absence_reported" : "leave.requested",
      targetType: "workforce",
      targetId: id,
      detail: `${employee.fullName} ${parsed.data.kind} ${parsed.data.startsAt}..${parsed.data.endsAt}${hours != null ? ` · ${formatLeaveHours(hours)}h from the assigned balance` : ""}`,
      idempotencyKey: `audit:leave.requested:${id}`,
    });
    outbox(
      employee.orgId,
      "leave.requested",
      `${employee.fullName} ${parsed.data.reportedAbsence ? "reported an absence" : "requested leave"} (${parsed.data.kind}). Review in People. Medical details are not included.`,
    );
    await emitWorkplaceOrgNotify({
      orgId: employee.orgId,
      exceptUserId: session.user.id,
      entry: {
        kind: "employment",
        section: "workplace",
        title: parsed.data.reportedAbsence ? `${employee.fullName} reported an absence` : `${employee.fullName} requested leave`,
        body: `${parsed.data.kind} · ${parsed.data.startsAt.slice(0, 10)} – ${parsed.data.endsAt.slice(0, 10)}`,
        href: employerLeaveHref({ employeeId: employee.id, highlight: id }),
        actionRequired: true,
        sourceKey: leaveSourceKey(id),
        idempotencyKey: `leave.requested:${id}:mgr`,
      },
    });
    commit();
    revalidatePath("/candidate/employee");
    revalidatePath("/employer/employees");
    revalidatePath("/employer/payroll/leave");
    revalidatePath("/employer/roster");
    return { leaveId: id };
  });
}

function buildLeaveDecisionWhatChanges(
  orgId: string,
  leaveId: string,
  approve: boolean,
): {
  employee: Employee;
  leave: NonNullable<Employee["leave"]>[number];
  whatChanges: WhatChangesPreview;
} {
  const state = wf();
  const employee = (state.employees ?? []).find((e) => e.orgId === orgId && e.leave.some((l) => l.id === leaveId));
  const leave = employee?.leave.find((l) => l.id === leaveId);
  if (!employee || !leave) throw new UserFacingError("Leave record not found in this organisation.");
  if (leave.status !== "pending") throw new UserFacingError("This leave has already been decided.");
  const whatChanges = previewLeaveDecisionChanges({
    orgId,
    employee,
    leave,
    approve,
    assignments: state.shiftAssignments ?? [],
    shifts: state.shiftDemands ?? [],
  });
  return { employee, leave, whatChanges };
}

/** Preview What changes? for a leave approve/decline before the manager confirms. */
export async function previewLeaveDecision(
  leaveId: string,
  approve: boolean,
  plannedFingerprint?: string,
): Promise<
  ActionResult<{
    whatChanges: WhatChangesPreview;
    whatChangesStillValid: boolean;
    whatChangesDiverged: string[];
  }>
> {
  return run(async () => {
    const ctx = await requireEmployer("roster:edit");
    const { whatChanges } = buildLeaveDecisionWhatChanges(ctx.org.id, leaveId, approve);
    const check = compareWhatChangesFingerprint(plannedFingerprint, whatChanges);
    return {
      whatChanges,
      whatChangesStillValid: check.stillValid,
      whatChangesDiverged: check.diverged,
    };
  });
}

/**
 * Manager decides leave for their own organisation only. Approval feeds coverage and gap alerts; it never fabricates paid entitlement.
 * When plannedFingerprint is provided, execution revalidates and blocks on drift.
 */
export async function decideLeave(leaveId: string, approve: boolean, plannedFingerprint?: string): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const ctx = await requireEmployer("roster:edit");
    const state = wf();
    const { employee, leave, whatChanges } = buildLeaveDecisionWhatChanges(ctx.org.id, leaveId, approve);
    const check = compareWhatChangesFingerprint(plannedFingerprint, whatChanges);
    if (!check.stillValid) throw new UserFacingError(STALE_WHAT_CHANGES_MESSAGE);
    leave.status = approve ? "approved" : "declined";
    leave.decidedBy = ctx.user.id;
    leave.decidedAt = now();
    leave.updatedAt = now();
    const sourceKey = leaveSourceKey(leaveId);
    await recordWorkplaceAudit({
      orgId: ctx.org.id,
      actorId: ctx.user.id,
      action: approve ? "leave.approved" : "leave.declined",
      targetType: "workforce",
      targetId: leaveId,
      detail: employee.fullName,
      idempotencyKey: `audit:leave.${approve ? "approved" : "declined"}:${leaveId}`,
    });
    if (approve) queueGapAlerts(state, ctx.org.id); // approved absence may open a gap
    await emitEmployeeNotification(employee, {
      kind: "employment",
      title: approve ? "Leave approved" : "Leave declined",
      body: `${leave.kind} · ${leave.startsAt.slice(0, 10)} – ${leave.endsAt.slice(0, 10)}`,
      href: employeeRequestsHref({ employment: employee.id, highlight: leaveId }),
      section: "my_job",
      sourceKey,
      idempotencyKey: `leave.${approve ? "approved" : "declined"}:${leaveId}:emp`,
    });
    await clearWorkplaceNotificationSource(sourceKey);
    commit();
    revalidatePath("/employer/employees");
    revalidatePath("/employer/roster");
    revalidatePath("/employer/payroll/leave");
    revalidatePath("/employer/requests");
    revalidatePath("/candidate/employee");
  });
}

const amendLeaveSchema = z
  .object({
    leaveId: z.string().min(1),
    startsAt: z.string().refine((v) => !Number.isNaN(new Date(v).getTime()), "Invalid start."),
    endsAt: z.string().refine((v) => !Number.isNaN(new Date(v).getTime()), "Invalid end."),
    note: z.string().max(500).optional(),
  })
  .superRefine((v, ctx) => {
    if (new Date(v.endsAt) <= new Date(v.startsAt)) ctx.addIssue({ code: "custom", message: "End must be after start.", path: ["endsAt"] });
  });

/** Employee amends their own pending leave / absence (dates/note only). */
export async function amendLeave(input: z.infer<typeof amendLeaveSchema>): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const parsed = amendLeaveSchema.safeParse(input);
    if (!parsed.success) throw new UserFacingError(parsed.error.issues[0]?.message ?? "Check the leave details.");
    const session = await getSessionUser();
    if (!session) throw new UserFacingError("Sign in required.");
    const state = wf();
    const { employmentsFor } = await import("@/server/auth/employee");
    const mine = employmentsFor(state, session.user.id, session.user.candidateId);
    const employee = mine.find((e) => e.leave.some((l) => l.id === parsed.data.leaveId));
    const leave = employee?.leave.find((l) => l.id === parsed.data.leaveId);
    if (!employee || !leave) throw new UserFacingError("Leave record not found.");
    if (leave.status !== "pending") throw new UserFacingError("Only pending leave can be amended.");
    leave.startsAt = parsed.data.startsAt;
    leave.endsAt = parsed.data.endsAt;
    if (parsed.data.note !== undefined) leave.note = parsed.data.note || undefined;
    employee.version++;
    employee.updatedAt = now();
    const sourceKey = leaveSourceKey(leave.id);
    await recordWorkplaceAudit({
      orgId: employee.orgId,
      actorId: session.user.id,
      action: "leave.amended",
      targetType: "workforce",
      targetId: leave.id,
      detail: `${employee.fullName} ${leave.startsAt}..${leave.endsAt}`,
      idempotencyKey: `audit:leave.amended:${leave.id}:${leave.startsAt}:${leave.endsAt}`,
    });
    await emitWorkplaceOrgNotify({
      orgId: employee.orgId,
      exceptUserId: session.user.id,
      entry: {
        kind: "employment",
        section: "workplace",
        title: `${employee.fullName} amended leave`,
        body: `${leave.kind} · ${leave.startsAt.slice(0, 10)} – ${leave.endsAt.slice(0, 10)}`,
        href: employerLeaveHref({ employeeId: employee.id, highlight: leave.id }),
        actionRequired: true,
        sourceKey,
        idempotencyKey: `leave.amended:${leave.id}:${leave.startsAt}:${leave.endsAt}:mgr`,
      },
    });
    commit();
    revalidatePath("/candidate/employee");
    revalidatePath("/employer/employees");
    revalidatePath("/employer/payroll/leave");
    revalidatePath("/employer/roster");
    revalidatePath("/employer/requests");
  });
}

/** Employee withdraws their own pending leave / absence. */
export async function withdrawLeave(leaveId: string): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const session = await getSessionUser();
    if (!session) throw new UserFacingError("Sign in required.");
    const state = wf();
    const { employmentsFor } = await import("@/server/auth/employee");
    const mine = employmentsFor(state, session.user.id, session.user.candidateId);
    const employee = mine.find((e) => e.leave.some((l) => l.id === leaveId));
    const leave = employee?.leave.find((l) => l.id === leaveId);
    if (!employee || !leave) throw new UserFacingError("Leave record not found.");
    if (leave.status !== "pending") throw new UserFacingError("Only pending leave can be withdrawn.");
    leave.status = "withdrawn";
    employee.version++;
    employee.updatedAt = now();
    const sourceKey = leaveSourceKey(leave.id);
    await recordWorkplaceAudit({
      orgId: employee.orgId,
      actorId: session.user.id,
      action: "leave.withdrawn",
      targetType: "workforce",
      targetId: leave.id,
      detail: employee.fullName,
      idempotencyKey: `audit:leave.withdrawn:${leave.id}`,
    });
    await emitWorkplaceOrgNotify({
      orgId: employee.orgId,
      exceptUserId: session.user.id,
      entry: {
        kind: "employment",
        section: "workplace",
        title: `${employee.fullName} withdrew leave`,
        body: `${leave.kind} · ${leave.startsAt.slice(0, 10)} – ${leave.endsAt.slice(0, 10)}`,
        href: employerLeaveHref({ employeeId: employee.id, highlight: leave.id }),
        sourceKey,
        idempotencyKey: `leave.withdrawn:${leave.id}:mgr`,
      },
    });
    await clearWorkplaceNotificationSource(sourceKey);
    commit();
    revalidatePath("/candidate/employee");
    revalidatePath("/employer/employees");
    revalidatePath("/employer/payroll/leave");
    revalidatePath("/employer/roster");
    revalidatePath("/employer/requests");
  });
}

/** Employee asks for an open shift. Checks eligibility/conflicts; a request alone assigns nothing. */
export async function requestExtraHours(shiftId: string, note = "", clientRequestId?: string): Promise<ActionResult<{ requestId: string }>> {
  return run(async () => {
    const session = await getSessionUser();
    if (!session) throw new UserFacingError("Sign in required.");
    const repo = getWorkforceRepo();
    const mine = await listEmploymentsForUser(session.user.id, { candidateId: session.user.candidateId });
    if (!mine.length) throw new UserFacingError("You are not employed by this organisation.");

    let shift = null as Awaited<ReturnType<typeof repo.getShiftDemand>>;
    let employee = null as (typeof mine)[number] | null;
    for (const emp of mine) {
      const found = await repo.getShiftDemand(emp.orgId, shiftId);
      if (found) {
        shift = found;
        employee = emp;
        break;
      }
    }
    if (!shift || !employee) throw new UserFacingError("Shift not found.");
    if (employee.orgId !== shift.orgId) throw new UserFacingError("You are not employed by this organisation.");
    if (employee.status !== "active") throw new UserFacingError("Only active employees can request extra hours.");

    const clientId = clientRequestId?.trim();
    if (clientId) {
      const existingById = await repo.getExtraHoursRequest(shift.orgId, clientId);
      if (existingById && existingById.employeeId === employee.id) {
        return { requestId: existingById.id };
      }
    }

    const [employees, assignments, pending] = await Promise.all([
      repo.listEmployees(shift.orgId),
      repo.listShiftAssignments(shift.orgId, { shiftId: shift.id }),
      repo.listExtraHoursRequests(shift.orgId, { employeeId: employee.id, shiftId: shift.id, status: "pending" }),
    ]);
    const option = employees
      .filter((e) => e.orgId === shift!.orgId)
      .map((e) => internalOption(e, shift!, assignments))
      .find((o) => o.employeeId === employee!.id);
    const err = validateExtraHoursRequestCreate({
      employeeId: employee.id,
      shift,
      option,
      existingPending: pending,
    });
    if (err) throw new UserFacingError(err);

    const at = now();
    const request: ExtraHoursRequest = {
      id: clientId || newId("xhr"),
      orgId: shift.orgId,
      employeeId: employee.id,
      shiftId: shift.id,
      status: "pending",
      note: note.trim() || undefined,
      createdAt: at,
      updatedAt: at,
    };
    const saved = await repo.insertExtraHoursRequest(request);
    const sourceKey = extraHoursSourceKey(saved.id);
    await recordWorkplaceAudit({
      orgId: shift.orgId,
      actorId: session.user.id,
      action: "extra_hours.requested",
      targetType: "workforce",
      targetId: saved.id,
      detail: `${employee.fullName} → ${shift.roleTitle}`,
      idempotencyKey: `audit:extra_hours.requested:${saved.id}`,
    });
    await emitWorkplaceOrgNotify({
      orgId: shift.orgId,
      exceptUserId: session.user.id,
      entry: {
        kind: "roster",
        section: "workplace",
        title: `${employee.fullName} requested extra hours`,
        body: `${shift.roleTitle} · ${shift.workplaceLabel}`,
        href: employerScheduleHref({ shiftId: shift.id, week: weekMondayParam(shift.startsAt, shift.timezone) }),
        actionRequired: true,
        sourceKey,
        idempotencyKey: `extra_hours.requested:${saved.id}:mgr`,
      },
    });
    revalidatePath("/candidate/employee");
    revalidatePath("/employer/roster");
    revalidatePath("/employer/requests");
    return { requestId: saved.id };
  });
}

/** Manager decision. Approval prepares an accepted assignment — the manager still confirms it before it counts as cover. */
export async function decideExtraHours(requestId: string, approve: boolean): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const ctx = await requireEmployer("roster:edit");
    const repo = getWorkforceRepo();
    const req = await repo.getExtraHoursRequest(ctx.org.id, requestId);
    if (!req) throw new UserFacingError("Request not found in this organisation.");

    const shift = await repo.getShiftDemand(ctx.org.id, req.shiftId);
    if (shift) {
      const scopeErr = assertWorkplaceRosterScope(ctx.access.locations, {
        id: shift.workplaceId,
        label: shift.workplaceLabel,
      });
      if (scopeErr) throw new UserFacingError(scopeErr);
    }

    // Idempotent retry of the same decision.
    if (req.status === (approve ? "approved" : "declined")) return;

    const [employees, assignments] = await Promise.all([
      repo.listEmployees(ctx.org.id),
      shift ? repo.listShiftAssignments(ctx.org.id, { shiftId: shift.id }) : Promise.resolve([] as ShiftAssignment[]),
    ]);
    const option = shift
      ? employees
          .filter((e) => e.orgId === ctx.org.id)
          .map((e) => internalOption(e, shift, assignments))
          .find((o) => o.employeeId === req.employeeId)
      : undefined;

    const working = { ...req };
    const assignmentsWorking = assignments.map((a) => ({ ...a }));
    const decided = decideExtraHoursAtomic({
      req: working,
      approve,
      shift: shift ?? undefined,
      option,
      assignments: assignmentsWorking,
      now: now(),
      actorId: ctx.user.id,
      newId,
    });
    if (!decided.ok) {
      // Persist expiry / auto-decline when domain closed the request.
      if (working.status !== req.status) {
        await repo.upsertExtraHoursRequest(working);
      }
      throw new UserFacingError(decided.error);
    }

    try {
      await repo.commitExtraHoursDecision({
        request: working,
        approve,
        newAssignment: decided.newAssignment,
        actorId: ctx.user.id,
      });
    } catch (err) {
      if (isStorageError(err) && err.code === "conflict") throw new UserFacingError(err.message);
      throw err;
    }

    const sourceKey = extraHoursSourceKey(requestId);
    await recordWorkplaceAudit({
      orgId: ctx.org.id,
      actorId: ctx.user.id,
      action: approve ? "extra_hours.approved" : "extra_hours.declined",
      targetType: "workforce",
      targetId: requestId,
      detail: req.employeeId,
      idempotencyKey: `audit:extra_hours.${approve ? "approved" : "declined"}:${requestId}`,
    });
    const emp =
      employees.find((e) => e.id === req.employeeId) ??
      (dataMode() === "demo" ? findEmployee(ctx.org.id, req.employeeId) : undefined) ??
      (await getWorkforceRepo().getEmployee(ctx.org.id, req.employeeId));
    if (emp) {
      await emitEmployeeNotification(emp, {
        kind: "roster",
        title: approve ? "Extra hours approved" : "Extra hours declined",
        body: shift ? `${shift.roleTitle} · ${shift.workplaceLabel}` : "Your extra-hours request was decided.",
        href: approve ? employeeScheduleHref({ employment: emp.id, shiftId: req.shiftId }) : employeeRequestsHref({ employment: emp.id, highlight: requestId }),
        section: "my_job",
        sourceKey,
        idempotencyKey: `extra_hours.${approve ? "approved" : "declined"}:${requestId}:emp`,
      });
    }
    await clearWorkplaceNotificationSource(sourceKey);
    revalidatePath("/employer/employees");
    revalidatePath("/employer/roster");
    revalidatePath("/employer/requests");
    revalidatePath("/candidate/employee");
  });
}

export async function withdrawExtraHours(requestId: string): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const session = await getSessionUser();
    if (!session) throw new UserFacingError("Sign in required.");
    const repo = getWorkforceRepo();
    const mine = await listEmploymentsForUser(session.user.id, { candidateId: session.user.candidateId });
    let req: ExtraHoursRequest | null = null;
    let employee: Employee | null = null;
    for (const emp of mine) {
      const found = await repo.getExtraHoursRequest(emp.orgId, requestId);
      if (found && found.employeeId === emp.id) {
        req = found;
        employee = emp;
        break;
      }
    }
    if (!req || !employee) throw new UserFacingError("Request not found.");
    const working = { ...req };
    const result = withdrawExtraHoursRequest({ req: working, actorEmployeeId: employee.id, now: now() });
    if (!result.ok) throw new UserFacingError(result.error);
    await repo.upsertExtraHoursRequest(working);
    const sourceKey = extraHoursSourceKey(requestId);
    await recordWorkplaceAudit({
      orgId: req.orgId,
      actorId: session.user.id,
      action: "extra_hours.withdrawn",
      targetType: "workforce",
      targetId: requestId,
      detail: employee.fullName,
      idempotencyKey: `audit:extra_hours.withdrawn:${requestId}`,
    });
    await clearWorkplaceNotificationSource(sourceKey);
    revalidatePath("/candidate/employee");
    revalidatePath("/employer/requests");
  });
}

// ---------------------------------------------------------------- Fill these hours (coverage planner)
/**
 * Explainable cover plan for the actual uncovered intervals of one shift:
 * internal staff first, then opted-in candidates, scored on marginal
 * uncovered worker-minutes removed. Deterministic greedy heuristic —
 * disclosed as not globally optimal. Nothing here hires or confirms anyone.
 */
export async function getCoverPlan(shiftId: string): Promise<
  ActionResult<{
    gaps: { startsAt: string; endsAt: string; missing: number }[];
    uncoveredWorkerMinutes: number;
    plan: ReturnType<typeof buildCoverPlans>["best"];
    alternatives: ReturnType<typeof buildCoverPlans>["alternatives"];
  }>
> {
  return run(async () => {
    const ctx = await requireEmployer("roster:view");
    const state = wf();
    const shift = findShift(ctx.org.id, shiftId);
    if (!shift) throw new UserFacingError("Shift not found.");
    const gapRow = shiftGaps(state, ctx.org.id, { assignmentStatuses: [...OPERATIONAL_COVERAGE_STATUSES] }).find((g) => g.shift.id === shiftId);
    const gaps = gapRow?.gaps ?? [];
    if (!gaps.length) throw new UserFacingError("This shift is already fully covered by confirmed assignments.");
    const shiftAssignments = (state.shiftAssignments ?? []).filter((a) => a.shiftId === shift.id && a.orgId === ctx.org.id);
    const people: PlannerPerson[] = internalOptions(state, shift).map((o) => ({
      id: o.employeeId,
      name: o.name,
      kind: "internal" as const,
      status:
        o.status === "eligible_full"
          ? "eligible_full"
          : o.status === "eligible_partial"
            ? "eligible_partial"
            : o.status === "needs_confirmation"
              ? "needs_confirmation"
              : o.status === "unverified"
                ? "unverified"
                : "unavailable",
      coveredIntervals: o.coverage.coveredIntervals,
      baselineIntervals: baselineIntervalsForPerson(shiftAssignments, o.employeeId, shift),
    }));
    // External suggestions go through the SAME marketplace policies as
    // discovery: permission + opt-in/pause/hidden-org/applicant-only, and
    // identity stays redacted (alias) until the proper visibility stage.
    // Availability alone is never eligibility: essential skills/qualifications
    // are checked with known/unknown distinctions.
    if (ctx.can("marketplace:search")) {
      const { isDiscoverableBy, aliasFor } = await import("@/server/queries/marketplace");
      for (const cand of state.candidates) {
        if (!isDiscoverableBy(cand, ctx.org.id)) continue;
        const missingSkill = shift.requiredSkills.some((sk) => !cand.skills.some((x) => x.toLowerCase() === sk.toLowerCase()));
        if (missingSkill) continue; // known essential failure — never suggested as cover
        let unknownQual = false,
          missingQual = false;
        for (const q of shift.requiredQualifications) {
          const fact = cand.qualifications.find((x) => x.name.toLowerCase() === q.toLowerCase());
          if (!fact) missingQual = true;
          else if (fact.expiresAt && new Date(fact.expiresAt) < new Date(shift.startsAt)) missingQual = true;
          else if (!fact.expiresAt) unknownQual = true;
        }
        if (missingQual) continue;
        const cov = strictDatedCoverage(cand.availability, shift, shift.timezone);
        if (cov.coveredMs <= 0) continue;
        const stale = Date.now() - new Date(cand.availabilityUpdatedAt).getTime() > 14 * 86_400_000;
        const status = unknownQual || stale || cov.status === "needs_confirmation" ? ("needs_confirmation" as const) : ("eligible_partial" as const);
        people.push({
          id: cand.id,
          name: aliasFor(cand.id),
          kind: "candidate",
          status,
          coveredIntervals: cov.coveredIntervals,
          preferenceFit: `Availability updated ${cand.availabilityUpdatedAt.slice(0, 10)}${stale ? " (stale — needs fresh confirmation)" : ""}${unknownQual ? " · qualification currency unknown" : ""}`,
        });
      }
    }
    const { best, alternatives } = buildCoverPlans(
      gaps.map((g) => ({ startsAt: g.startsAt, endsAt: g.endsAt, required: g.missing })),
      people,
    );
    return { gaps, uncoveredWorkerMinutes: gapRow?.uncoveredWorkerMinutes ?? 0, plan: best, alternatives };
  });
}

/**
 * Approve a reviewed cover plan: prepares internal proposals for the internal
 * contributors and creates/links ONE recruitment request for the remaining
 * gap. Publishing and hiring stay explicit separate steps. Retry-safe.
 */
export async function approveCoverPlan(
  shiftId: string,
  expectedRevision?: number,
): Promise<ActionResult<{ requestId?: string; proposed: number; failures: string[]; confirmedUncoveredWorkerMinutes: number; potentialRemainingWorkerMinutes: number }>> {
  return run(async () => {
    const ctx = await requireEmployer("roster:edit");
    const shift = findShift(ctx.org.id, shiftId);
    if (!shift) throw new UserFacingError("Shift not found.");
    if (expectedRevision !== undefined && shift.revision !== expectedRevision) {
      throw new UserFacingError("This shift changed since the plan was reviewed. Review the cover plan again before approving.");
    }
    const planRes = await getCoverPlan(shiftId);
    if (!planRes.ok || !planRes.data) throw new UserFacingError(planRes.ok ? "No cover plan available." : planRes.error);
    const plan = planRes.data.plan;
    const failures: string[] = [];
    let proposed = 0;
    const st = wf();
    for (const c of plan.contributions) {
      if (c.kind !== "internal") continue;
      const employee = findEmployee(ctx.org.id, c.personId);
      if (!employee) {
        failures.push(`Proposal for ${c.name} failed: employee not found.`);
        continue;
      }
      const option = internalOptions(st, shift).find((o) => o.employeeId === c.personId);
      const blocked = option ? fatalPlacementReason(option) : "Not eligible.";
      if (blocked) {
        failures.push(`Proposal for ${c.name} failed: ${blocked}`);
        continue;
      }
      const live = (st.shiftAssignments ?? []).filter(
        (a) => a.shiftId === shiftId && a.employeeId === c.personId && a.status !== "declined" && a.status !== "withdrawn",
      );
      const fresh = intervalsBeyondBaseline(c.intervals, live);
      if (!fresh.length) {
        proposed++;
        continue;
      }
      for (const interval of fresh) {
        const planBreaks = await personBreakPlan(ctx.org, shift.workplaceId, findEmployee(ctx.org.id, c.personId), interval.startsAt, interval.endsAt, shift.timezone || ctx.org.settings.timezone || "Australia/Sydney");
        st.shiftAssignments!.unshift({
          id: newId("asn"),
          orgId: ctx.org.id,
          shiftId,
          employeeId: c.personId,
          startsAt: interval.startsAt,
          endsAt: interval.endsAt,
          status: "proposed",
          version: 1,
          ...planBreaks,
          createdAt: now(),
          updatedAt: now(),
        });
      }
      proposed++;
      workforceAudit(ctx.org.id, ctx.user.id, "roster.cover_proposed", shift.id, `${employee.fullName} ${fresh.map((i) => `${i.startsAt}–${i.endsAt}`).join(", ")}`);
      notifyEmployee(employee, {
        kind: "shift",
        title: `Shift proposed: ${shift.roleTitle}`,
        body: `${shift.workplaceLabel} · Review and respond. Accepting does not confirm the shift.`,
        href: employeeScheduleHref({ employment: employee.id, shiftId: shift.id }),
        section: "my_job",
        actionRequired: true,
      });
    }
    // External candidate cover is NEVER confirmed staffing. Any candidate in
    // the plan — even one who could cover every minute — creates/links the
    // approved recruiting next step; only a confirmed eligible assignment
    // (through hiring + rostering) can close the gap.
    const usesExternal = plan.contributions.some((c) => c.kind === "candidate");
    let requestId: string | undefined;
    if (usesExternal || plan.remainingWorkerMinutes > 0) {
      const r = await createRecruitmentRequest(
        shiftId,
        "Created from an approved cover plan (Fill these hours). Candidate suggestions are potential cover only — hiring and confirmed rostering remain explicit.",
      );
      if (r.ok && r.data) requestId = r.data.requestId;
      else if (!r.ok) failures.push(`Recruiting next step failed: ${r.error}`);
    }
    workforceAudit(ctx.org.id, ctx.user.id, "roster.cover_plan_approved", shift.id, `proposed ${proposed}, external ${usesExternal}, failures ${failures.length}`);
    commit();
    revalidatePath("/employer/roster");
    if (failures.length && proposed === 0 && !requestId) throw new UserFacingError(`Nothing could be prepared: ${failures.join(" ")}`);
    const confirmedUncoveredWorkerMinutes =
      shiftGaps(st, ctx.org.id, { assignmentStatuses: [...OPERATIONAL_COVERAGE_STATUSES] }).find((g) => g.shift.id === shiftId)?.uncoveredWorkerMinutes ?? 0;
    return {
      requestId,
      proposed,
      failures,
      confirmedUncoveredWorkerMinutes,
      potentialRemainingWorkerMinutes: plan.remainingWorkerMinutes,
    };
  });
}

/** Live ABA is blocked for synthetic runs and until bank acceptance exists. Never marks anything paid. */
export async function exportAba(payRunId: string): Promise<ActionResult<{ content: string }>> {
  return run(async () => {
    const ctx = await requireEmployer("payroll:export_aba");
    await requireUnlocked(ctx);
    const state = wf();
    const runRec = state.payRuns!.find((p) => p.id === payRunId && p.orgId === ctx.org.id);
    if (!runRec) throw new UserFacingError("Pay run not found.");
    if (runRec.synthetic) throw new UserFacingError("Blocked: this is a synthetic pay run. Synthetic calculations cannot produce live payment instructions (see Payroll compliance register).");
    if (runRec.status !== "finalised") throw new UserFacingError("Only a finalised pay run can be exported.");
    throw new UserFacingError("Blocked: live ABA export is not enabled until bank specification acceptance is evidenced.");
    // Unreachable in demo; real generation is generateAba() with bank-issued config.
    void generateAba;
  });
}

// ---------------------------------------------------------------- automatic superannuation (demo authorisation)

function demoAuthCode() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

/**
 * Submit unpaid super for a pay run for approval — sends a demo SMS/email
 * authorisation code (no live provider). Does not move money.
 */
export async function submitSuperForApproval(payRunId: string, channel: "sms" | "email" = "sms"): Promise<ActionResult<{ maskedDestination: string; demoCode: string }>> {
  return run(async () => {
    const ctx = await requireEmployer("payroll:approve");
    const state = wf();
    const runRec = state.payRuns!.find((p) => p.id === payRunId && p.orgId === ctx.org.id);
    if (!runRec) throw new UserFacingError("Payment batch not found.");
    if (runRec.totals.superCents <= 0) throw new UserFacingError("This batch has no super contributions.");
    if (runRec.superPayment?.status === "paid") {
      throw new UserFacingError("This super batch is already paid.");
    }
    // Finalised wage runs may still have unpaid Automatic Super lodgement.
    if (runRec.status === "finalised" && !runRec.superPayment) {
      throw new UserFacingError("This super batch is already paid.");
    }
    if (runRec.superPayment?.status === "awaiting_code") {
      // Allow re-submit (new channel / new code).
    } else if (runRec.superPayment && runRec.superPayment.status !== "unpaid") {
      throw new UserFacingError("This super batch cannot be submitted.");
    }
    // Mark unpaid if the run is still open (calculated/approved) without an explicit flag.
    if (!runRec.superPayment) runRec.superPayment = { status: "unpaid" };
    const { maskEmail, maskPhone } = await import("@/lib/payroll/super-batches");
    const code = demoAuthCode();
    const phone = ctx.user.email.includes("@") ? "+61 400 000 000" : "+61 400 000 000";
    // Prefer a demo mobile derived from the authoriser profile when present.
    const maskedDestination = channel === "email" ? maskEmail(ctx.user.email) : maskPhone(phone);
    runRec.superPayment = {
      status: "awaiting_code",
      channel,
      demoCode: code,
      codeSentAt: now(),
      submittedAt: now(),
      maskedDestination,
    };
    runRec.updatedAt = now();
    runRec.version++;
    workforceAudit(ctx.org.id, ctx.user.id, "super.submitted_for_approval", payRunId, `${channel} · ${runRec.totals.superCents}c`);
    commit();
    revalidatePath("/employer/payroll/super");
    revalidatePath(`/employer/payroll/super/${payRunId}`);
    return { maskedDestination, demoCode: code };
  });
}

/** Resend the demo authorisation code for a batch awaiting approval. */
export async function resendSuperAuthCode(payRunId: string): Promise<ActionResult<{ demoCode: string; maskedDestination: string }>> {
  return run(async () => {
    const ctx = await requireEmployer("payroll:approve");
    const state = wf();
    const runRec = state.payRuns!.find((p) => p.id === payRunId && p.orgId === ctx.org.id);
    if (!runRec?.superPayment || runRec.superPayment.status !== "awaiting_code") {
      throw new UserFacingError("No pending authorisation for this batch.");
    }
    const code = demoAuthCode();
    runRec.superPayment.demoCode = code;
    runRec.superPayment.codeSentAt = now();
    runRec.updatedAt = now();
    runRec.version++;
    workforceAudit(ctx.org.id, ctx.user.id, "super.auth_code_resent", payRunId, runRec.superPayment.channel ?? "sms");
    commit();
    return {
      demoCode: code,
      maskedDestination: runRec.superPayment.maskedDestination ?? "***",
    };
  });
}

/** Approve and pay super after entering the authorisation code (demo lodging only). */
export async function approveSuperPayment(payRunId: string, code: string): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const ctx = await requireEmployer("payroll:approve");
    const state = wf();
    const runRec = state.payRuns!.find((p) => p.id === payRunId && p.orgId === ctx.org.id);
    if (!runRec?.superPayment || runRec.superPayment.status !== "awaiting_code") {
      throw new UserFacingError("Submit this batch for approval before entering a code.");
    }
    const expected = runRec.superPayment.demoCode?.trim();
    if (!expected || code.trim() !== expected) throw new UserFacingError("That authorisation code is incorrect. Try again or send a new code.");
    runRec.superPayment = {
      ...runRec.superPayment,
      status: "paid",
      paidAt: now(),
      demoCode: undefined,
    };
    runRec.approvedBy ??= ctx.user.id;
    runRec.updatedAt = now();
    runRec.version++;
    workforceAudit(ctx.org.id, ctx.user.id, "super.approved_and_paid", payRunId, `synthetic lodging · ${runRec.totals.superCents}c`);
    commit();
    revalidatePath("/employer/payroll/super");
    revalidatePath(`/employer/payroll/super/${payRunId}`);
  });
}

/** Reject a pending super authorisation and return the batch to unpaid. */
export async function rejectSuperPayment(payRunId: string): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const ctx = await requireEmployer("payroll:approve");
    const state = wf();
    const runRec = state.payRuns!.find((p) => p.id === payRunId && p.orgId === ctx.org.id);
    if (!runRec?.superPayment || runRec.superPayment.status !== "awaiting_code") {
      throw new UserFacingError("Nothing to reject for this batch.");
    }
    runRec.superPayment = { status: "unpaid", rejectedAt: now() };
    runRec.updatedAt = now();
    runRec.version++;
    workforceAudit(ctx.org.id, ctx.user.id, "super.payment_rejected", payRunId, "");
    commit();
    revalidatePath("/employer/payroll/super");
    revalidatePath(`/employer/payroll/super/${payRunId}`);
  });
}

const teamMemberCoreSchema = z.object({
  employeeId: z.string().min(1),
  firstName: z.string().trim().min(1).max(80).optional(),
  lastName: z.string().trim().max(80).optional(),
  email: z.string().trim().email().optional(),
  mobile: z.string().trim().max(40).optional(),
  roleTitle: z.string().trim().max(120).optional(),
  workplaceIds: z.array(z.string().min(1)).max(20).optional(),
  employmentType: z.enum(["full_time", "part_time", "casual"]).optional(),
  /** Null clears the maximum. */
  maxWeeklyHours: z.number().min(0).max(80).nullable().optional(),
  /** Base hourly rate in cents (before casual loading and penalties). Needs payroll:manage_data. */
  hourlyRateCents: z.number().int().min(0).max(100_000).nullable().optional(),
  /** Annual salary in cents, for salaried staff instead of an hourly rate. Null switches back to hourly. Needs payroll:manage_data. */
  annualSalaryCents: z.number().int().min(0).max(100_000_000).nullable().optional(),
  /** Weekly minimum for the auto-roster. Null clears it. */
  minWeeklyHours: z.number().min(0).max(80).nullable().optional(),
  /** When set, employment-term What changes? must still match at save. */
  plannedFingerprint: z.string().min(1).optional(),
});

function teamMemberTermPreview(
  orgId: string,
  employee: Employee,
  after: {
    roleTitle?: string;
    employmentTypes?: string[];
    workplaceIds?: string[];
  },
): WhatChangesPreview {
  const state = wf();
  return previewEmploymentTermChanges({
    orgId,
    employee,
    before: {
      roleTitle: employee.roleTitle,
      hourlyRateCents: employee.hourlyRateCents,
      employmentTypes: employee.employmentTypes,
      workplaceIds: employee.workplaceIds,
    },
    after: {
      roleTitle: after.roleTitle ?? employee.roleTitle,
      hourlyRateCents: employee.hourlyRateCents,
      employmentTypes: after.employmentTypes ?? employee.employmentTypes,
      workplaceIds: after.workplaceIds ?? employee.workplaceIds,
    },
    draftPayRuns: (state.payRuns ?? []).filter((p) => p.orgId === orgId && (p.status === "draft" || p.status === "calculated" || p.status === "needs_recalculation")),
  });
}

/** Preview employment-term impact before saving My Team core fields. */
export async function previewTeamMemberTermChanges(input: {
  employeeId: string;
  roleTitle?: string;
  workplaceIds?: string[];
  employmentType?: "full_time" | "part_time" | "casual";
  plannedFingerprint?: string;
}): Promise<
  ActionResult<{
    whatChanges: WhatChangesPreview;
    whatChangesStillValid: boolean;
    whatChangesDiverged: string[];
  }>
> {
  return run(async () => {
    const ctx = await requireEmployer("employees:edit");
    const employee = findEmployee(ctx.org.id, input.employeeId);
    if (!employee) throw new UserFacingError("Employee not found.");
    const whatChanges = teamMemberTermPreview(ctx.org.id, employee, {
      roleTitle: input.roleTitle,
      workplaceIds: input.workplaceIds,
      employmentTypes: input.employmentType ? [input.employmentType] : undefined,
    });
    const check = compareWhatChangesFingerprint(input.plannedFingerprint, whatChanges);
    return {
      whatChanges,
      whatChangesStillValid: check.stillValid,
      whatChangesDiverged: check.diverged,
    };
  });
}

/** Updates core My Team profile fields (not tax/bank/super — those stay on Payroll). */
export async function updateTeamMemberCore(input: z.infer<typeof teamMemberCoreSchema>): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const ctx = await requireEmployer("employees:edit");
    const parsed = teamMemberCoreSchema.safeParse(input);
    if (!parsed.success) throw new UserFacingError(parsed.error.issues[0]?.message ?? "Check the details.");
    const v = parsed.data;
    const employee = findEmployee(ctx.org.id, v.employeeId);
    if (!employee) throw new UserFacingError("Employee not found.");
    // Demo/synthetic activation does not run Fair Work rule engines — mark as reviewed for roster eligibility.
    if (employee.rulesVerified !== true && employee.maxWeeklyHours != null) {
      employee.rulesVerified = true;
    }
    const nextRole = v.roleTitle !== undefined ? v.roleTitle || employee.roleTitle : employee.roleTitle;
    const nextWorkplaces = v.workplaceIds ?? employee.workplaceIds;
    const nextTypes = v.employmentType ? [v.employmentType] : employee.employmentTypes;
    const termsChanged =
      nextRole !== employee.roleTitle ||
      JSON.stringify([...nextWorkplaces].sort()) !== JSON.stringify([...employee.workplaceIds].sort()) ||
      JSON.stringify(nextTypes) !== JSON.stringify(employee.employmentTypes);
    if (termsChanged && v.plannedFingerprint) {
      const whatChanges = teamMemberTermPreview(ctx.org.id, employee, {
        roleTitle: nextRole,
        workplaceIds: nextWorkplaces,
        employmentTypes: nextTypes,
      });
      const check = compareWhatChangesFingerprint(v.plannedFingerprint, whatChanges);
      if (!check.stillValid) throw new UserFacingError(STALE_WHAT_CHANGES_MESSAGE);
    }
    if (v.firstName || v.lastName !== undefined) {
      const parts = employee.fullName.trim().split(/\s+/);
      const first = v.firstName ?? parts[0] ?? "";
      const last = v.lastName !== undefined ? v.lastName : parts.slice(1).join(" ");
      employee.fullName = [first, last].filter(Boolean).join(" ");
    }
    if (v.email !== undefined) employee.email = v.email;
    if (v.mobile !== undefined) employee.mobile = v.mobile || undefined;
    if (v.roleTitle !== undefined) employee.roleTitle = v.roleTitle || employee.roleTitle;
    if (v.workplaceIds) employee.workplaceIds = v.workplaceIds;
    const priorTypes = [...employee.employmentTypes];
    if (v.employmentType) employee.employmentTypes = [v.employmentType];
    if (v.maxWeeklyHours !== undefined) employee.maxWeeklyHours = v.maxWeeklyHours ?? undefined;
    if (v.hourlyRateCents !== undefined || v.annualSalaryCents !== undefined) {
      if (!ctx.can("payroll:manage_data")) throw new UserFacingError("You don't have permission to change pay rates.");
    }
    if (v.annualSalaryCents != null && v.annualSalaryCents > 0) {
      // Salaried: a fixed weekly amount (annual ÷ 52) instead of hours × rate.
      employee.payArrangement = "salaried";
      employee.salaryCentsWeekly = Math.round(v.annualSalaryCents / 52);
    } else if (v.annualSalaryCents === null || (v.hourlyRateCents != null && v.annualSalaryCents === undefined)) {
      employee.payArrangement = "hourly";
      employee.salaryCentsWeekly = undefined;
    }
    if (v.hourlyRateCents !== undefined) employee.hourlyRateCents = v.hourlyRateCents ?? undefined;
    if (v.minWeeklyHours !== undefined) {
      const next = v.minWeeklyHours ?? undefined;
      if (next != null && employee.maxWeeklyHours != null && employee.maxWeeklyHours < next) {
        throw new UserFacingError("Maximum hours can't be less than minimum hours.");
      }
      employee.conditions = { ...(employee.conditions ?? { effectiveFrom: now().slice(0, 10) }), contractedMinHoursPerWeek: next };
    }
    employee.updatedAt = now();
    employee.version++;
    const typeChanged =
      v.employmentType && JSON.stringify(priorTypes) !== JSON.stringify(employee.employmentTypes);
    if (typeChanged) {
      employee.payrollNotes = employee.payrollNotes ?? [];
      employee.payrollNotes.unshift({
        id: newId("note"),
        body: `Employment status changed from ${priorTypes[0]?.replaceAll("_", " ") ?? "unset"} to ${employee.employmentTypes[0]?.replaceAll("_", " ") ?? v.employmentType}.`,
        authorName: ctx.user.name,
        createdAt: now(),
      });
    }
    workforceAudit(
      ctx.org.id,
      ctx.user.id,
      typeChanged ? "employee.employment_status_changed" : "employee.team_profile_updated",
      employee.id,
      typeChanged
        ? `${priorTypes.join(",") || "none"} → ${employee.employmentTypes.join(",")}`
        : "core fields",
    );
    commit();
    revalidatePath("/employer/employees");
    revalidatePath(`/employer/employees/${employee.id}`);
    revalidatePath(`/employer/payroll/employees/${employee.id}`);
  });
}

const moveTeamMembersSchema = z.object({
  employeeIds: z.array(z.string().min(1)).min(1).max(50),
  destination: z.enum(["users", "admins", "archived"]),
});

function syncWorkplaceOversightAccess(orgId: string, employee: Employee, destination: "users" | "admins" | "archived") {
  const state = wf();
  if (!employee.userId) return;
  const member = state.members.find((m) => m.orgId === orgId && m.userId === employee.userId && m.role !== "owner");
  if (!member) return;
  ensureBuiltInSets(state, orgId);
  const workplaceSetId = builtInSetId(orgId, "workplace_manager");
  const set = state.permissionSets.find((s) => s.id === workplaceSetId);
  if (!set) return;

  if (destination === "admins") {
    if (member.permissionSetId === workplaceSetId) return;
    const current = state.permissionSets.find((s) => s.id === member.permissionSetId);
    // Never demote full-access / custom elevated sets into Workplace Manager.
    if (current && (current.builtIn === "full_access" || current.permissions.includes("payroll:approve") || current.permissions.includes("team:manage"))) {
      return;
    }
    employee.oversightPreviousPermissionSetId = member.permissionSetId;
    member.permissionSetId = workplaceSetId;
    member.role = "hiring_manager";
    return;
  }

  // Users or archive: restore previous set only if they currently hold Workplace Manager.
  if (member.permissionSetId === workplaceSetId) {
    const restore = employee.oversightPreviousPermissionSetId;
    const restoreOk = restore && state.permissionSets.some((s) => s.id === restore && s.orgId === orgId);
    member.permissionSetId = restoreOk ? restore! : builtInSetId(orgId, "hiring_manager");
    const restored = state.permissionSets.find((s) => s.id === member.permissionSetId);
    if (restored) member.role = restored.builtIn === "workplace_manager" ? "hiring_manager" : restored.builtIn === "full_access" ? "admin" : restored.assignedJobsOnly ? "hiring_manager" : "recruiter";
    employee.oversightPreviousPermissionSetId = undefined;
  }
}

/** Withdraws future assignments (including confirmed) when ending employment. Past confirmed stay. */
function withdrawFutureAssignments(orgId: string, employeeId: string, at: string): { withdrawn: number; confirmedFuture: number } {
  const state = wf();
  let withdrawn = 0;
  let confirmedFuture = 0;
  for (const a of state.shiftAssignments ?? []) {
    if (a.orgId !== orgId || a.employeeId !== employeeId) continue;
    if (a.status === "declined" || a.status === "withdrawn") continue;
    if (new Date(a.startsAt).getTime() < Date.now()) continue;
    if (a.status === "confirmed") confirmedFuture++;
    a.status = "withdrawn";
    a.updatedAt = at;
    a.version++;
    withdrawn++;
  }
  return { withdrawn, confirmedFuture };
}

function assertMoveTeamPermission(ctx: { can: (p: Permission) => boolean }, destination: "users" | "admins" | "archived", employees: Employee[]) {
  if (destination === "archived") {
    if (!ctx.can("employees:offboard")) {
      throw new UserFacingError("Ending employment requires employees:offboard.");
    }
    return;
  }
  const canManageAccess = ctx.can("employees:manage_access") || ctx.can("team:manage");
  if (!canManageAccess) {
    throw new UserFacingError("Changing team access requires employees:manage_access.");
  }
  if (destination === "users") {
    const reactivating = employees.some((e) => e.status === "ended" || e.status === "inactive");
    if (reactivating && !ctx.can("employees:offboard")) {
      throw new UserFacingError("Reactivating ended employment requires employees:offboard.");
    }
  }
}

/** Moves selected My Team people: users/admins (access) or archived (end employment → Former). */
export async function moveTeamMembers(input: z.infer<typeof moveTeamMembersSchema>): Promise<ActionResult<{ moved: number }>> {
  return run(async () => {
    const ctx = await requireEmployer();
    const parsed = moveTeamMembersSchema.safeParse(input);
    if (!parsed.success) throw new UserFacingError(parsed.error.issues[0]?.message ?? "Select people to move.");
    const { employeeIds, destination } = parsed.data;
    const targets = employeeIds.map((id) => findEmployee(ctx.org.id, id)).filter((e): e is Employee => !!e);
    if (!targets.length) throw new UserFacingError("No matching team members to move.");
    assertMoveTeamPermission(ctx, destination, targets);
    const at = now();
    let moved = 0;
    for (const employee of targets) {
      if (destination === "archived") {
        if (employee.status !== "ended" && employee.status !== "inactive") {
          employee.status = "ended";
          employee.endDate = at.slice(0, 10);
        }
        const withdrawn = withdrawFutureAssignments(ctx.org.id, employee.id, at);
        syncWorkplaceOversightAccess(ctx.org.id, employee, "archived");
        employee.updatedAt = at;
        employee.version++;
        moved++;
        workforceAudit(ctx.org.id, ctx.user.id, "employee.team_section_moved", employee.id, `archived; withdrew ${withdrawn.withdrawn} future assignment(s) (${withdrawn.confirmedFuture} confirmed)`);
      } else {
        employee.teamAccess = destination === "admins" ? "admin" : "user";
        if (employee.status === "ended" || employee.status === "inactive") {
          employee.status = "active";
          employee.endDate = undefined;
        }
        syncWorkplaceOversightAccess(ctx.org.id, employee, destination);
        employee.updatedAt = at;
        employee.version++;
        moved++;
        workforceAudit(ctx.org.id, ctx.user.id, "employee.team_section_moved", employee.id, destination);
      }
    }
    commit();
    revalidatePath("/employer/employees");
    revalidatePath("/employer/team");
    revalidatePath("/employer/roster");
    return { moved };
  });
}

/* ───────────────────────── Auto-roster ───────────────────────── */

function rosterWorkplace(org: Organisation, workplaceId: string | undefined) {
  const id = workplaceId || org.workplaces?.[0]?.id || "wp_main";
  const known = id === "wp_main" || (org.workplaces ?? []).some((w) => w.id === id);
  if (!known) throw new UserFacingError("Workspace not found in this organisation.");
  const place = (org.workplaces ?? []).find((w) => w.id === id);
  return { id, label: place?.label || org.name, timeZone: place?.timezone || org.settings.timezone || "Australia/Sydney" };
}

/** Weekly minimum: what the employer entered, or 38 for full time when nothing is entered. */
function weeklyMinimumHours(e: Employee): number | undefined {
  const set = e.conditions?.contractedMinHoursPerWeek;
  if (set != null) return set;
  return e.employmentTypes.includes("full_time") ? 38 : undefined;
}

async function autoRosterInputs(ctx: { org: Organisation }, weekMonday: string, workplaceId: string | undefined) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(weekMonday)) throw new UserFacingError("Choose a week.");
  const { buildAutoRoster, emptyStaffingPlan } = await import("@/lib/workforce/auto-roster");
  const { planIndustryBreaks } = await import("@/lib/workforce/award-breaks");
  const place = rosterWorkplace(ctx.org, workplaceId);
  const plan = ctx.org.settings.staffingPlans?.[place.id] ?? emptyStaffingPlan();
  const { shiftRulesOf } = await import("@/lib/workforce/auto-roster");
  const approvalHours = shiftRulesOf(plan).weeklyApprovalHours;
  const state = wf();
  const shifts = new Map((state.shiftDemands ?? []).filter((s) => s.orgId === ctx.org.id && s.status !== "cancelled").map((s) => [s.id, s]));
  const existing = (state.shiftAssignments ?? [])
    .filter((a) => a.orgId === ctx.org.id && a.status !== "declined" && a.status !== "withdrawn" && shifts.has(a.shiftId))
    .map((a) => ({ employeeId: a.employeeId, workplaceId: shifts.get(a.shiftId)!.workplaceId, startsAt: a.startsAt, endsAt: a.endsAt }));
  const breaks = workplaceBreakContext(ctx.org, place.id);
  const unpaidMinutesFor = (span: number) =>
    breaks.workplaceIndustry?.awardId ? planIndustryBreaks(span, breaks.workplaceIndustry, breaks.unpaidMealMinutes, false).unpaidMinutes : 0;
  const employees = (state.employees ?? []).filter((e) => e.orgId === ctx.org.id && e.status === "active");
  // First, people for the open places on shifts already in this week (made by hand, copied or published).
  const { fillOpenShifts } = await import("@/lib/workforce/fill-open-shifts");
  const weekEnd = addDaysToDate(weekMonday, 6);
  const weekShifts = [...shifts.values()].filter((s) => {
    if (s.workplaceId !== place.id) return false;
    const day = zonedParts(s.startsAt, s.timezone || place.timeZone).date;
    return day >= weekMonday && day <= weekEnd;
  });
  const orgAssignments = (state.shiftAssignments ?? []).filter((a) => a.orgId === ctx.org.id && shifts.has(a.shiftId));
  const { fills, gaps } = fillOpenShifts({ shifts: weekShifts, employees, assignments: orgAssignments });
  for (const f of fills) existing.push({ employeeId: f.employeeId, workplaceId: place.id, startsAt: f.startsAt, endsAt: f.endsAt });
  const result = buildAutoRoster({
    plan,
    weekMonday,
    timeZone: place.timeZone,
    workplaceId: place.id,
    people: employees.map((e) => ({
      id: e.id,
      name: e.fullName,
      status: e.status,
      startDate: e.startDate,
      endDate: e.endDate,
      workplaceIds: e.workplaceIds,
      availability: e.availability,
      leave: e.leave,
      minWeeklyHours: weeklyMinimumHours(e),
      // Past the approval line (38 hours unless changed) needs the employer's say, so the auto-roster stops there unless a higher maximum is set.
      maxWeeklyHours: e.maxWeeklyHours ?? approvalHours,
    })),
    existing,
    unpaidMinutesFor,
  });
  const { planHasOpenDays } = await import("@/lib/workforce/auto-roster");
  const planReady = planHasOpenDays(plan);
  // Without a staffing plan there is nothing extra to build, only the open places to fill.
  if (!planReady) {
    result.shifts = [];
    result.uncovered = [];
  }
  return { place, plan, result, employees, fills, gaps, planReady };
}

/** Save the opening hours, staff needed and shift-length rules for one workspace. */
export async function saveStaffingPlan(input: { workplaceId?: string; plan: unknown }): Promise<ActionResult<{ savedAt: string }>> {
  return run(async () => {
    const ctx = await requireEmployer("roster:edit");
    const { sanitizeStaffingPlan } = await import("@/lib/workforce/auto-roster");
    const place = rosterWorkplace(ctx.org, input.workplaceId);
    const plan = sanitizeStaffingPlan(input.plan);
    if (typeof plan === "string") throw new UserFacingError(plan);
    const savedAt = now();
    plan.updatedAt = savedAt;
    const org = wf().organisations.find((o) => o.id === ctx.org.id);
    if (!org) throw new UserFacingError("Organisation not found.");
    org.settings.staffingPlans = { ...(org.settings.staffingPlans ?? {}), [place.id]: plan };
    ctx.org.settings.staffingPlans = org.settings.staffingPlans;
    workforceAudit(ctx.org.id, ctx.user.id, "roster.staffing_plan_saved", place.id, `${place.label}`);
    commit();
    revalidatePath("/employer/roster");
    return { savedAt };
  });
}

/** Build the week without saving anything, so the employer can review it. */
export async function previewAutoRoster(input: { weekMonday: string; workplaceId?: string }) {
  return run(async () => {
    const ctx = await requireEmployer("roster:view");
    const { result, place, fills, gaps, planReady } = await autoRosterInputs(ctx, input.weekMonday, input.workplaceId);
    const weekEnd = addDaysToDate(input.weekMonday, 6);
    const draftCount = (wf().shiftDemands ?? []).filter((x) => {
      if (x.orgId !== ctx.org.id || x.status !== "draft" || x.workplaceId !== place.id) return false;
      const day = zonedParts(x.startsAt, x.timezone || place.timeZone).date;
      return day >= input.weekMonday && day <= weekEnd;
    }).length;
    return {
      ...result,
      workplaceLabel: place.label,
      planReady,
      fills,
      gaps,
      draftCount,
      canEdit: ctx.can("roster:edit"),
      canPublish: ctx.can("roster:publish"),
    };
  });
}

/** Add the auto-roster to the week as draft shifts. Nobody is notified until the week is published. */
export async function applyAutoRoster(input: { weekMonday: string; workplaceId?: string }): Promise<ActionResult<{ created: number; filled: number; uncovered: number; short: number }>> {
  return run(async () => {
    const ctx = await requireEmployer("roster:edit");
    const { autoShiftInstants } = await import("@/lib/workforce/auto-roster");
    const { result, place, plan, employees, fills, gaps } = await autoRosterInputs(ctx, input.weekMonday, input.workplaceId);
    if (!result.shifts.length && !fills.length) {
      if (gaps.length) throw new UserFacingError(`Nobody is free for ${gaps.length === 1 ? "the open shift" : `the ${gaps.length} open shifts`} this week (${gaps[0]!.why}).`);
      throw new UserFacingError(result.uncovered.length ? "Nobody is free for the times still needed this week." : "There are no open shifts to fill this week. Add a shift, or set Staff needed to build the week.");
    }
    const state = wf();
    const byId = new Map(employees.map((e) => [e.id, e]));
    // Put people on the open places of existing shifts. Published shifts tell the person now; drafts wait for Publish week.
    const told = new Set<string>();
    for (const f of fills) {
      const shift = (state.shiftDemands ?? []).find((x) => x.id === f.shiftId);
      if (!shift) continue;
      const employee = byId.get(f.employeeId);
      const planned = await personBreakPlan(ctx.org, place.id, employee, f.startsAt, f.endsAt, shift.timezone || place.timeZone);
      state.shiftAssignments!.unshift({
        id: newId("asn"),
        orgId: ctx.org.id,
        shiftId: f.shiftId,
        employeeId: f.employeeId,
        startsAt: f.startsAt,
        endsAt: f.endsAt,
        status: "proposed",
        version: 1,
        ...planned,
        createdAt: now(),
        updatedAt: now(),
      });
      if (shift.status === "published" && employee && !told.has(employee.id)) {
        told.add(employee.id);
        notifyEmployee(employee, {
          kind: "roster",
          title: "New shift for you",
          body: `${ctx.org.name} added you to a shift. Open your schedule to accept it.`,
          href: employeeScheduleHref({ employment: employee.id, shiftId: shift.id, week: input.weekMonday }),
          section: "my_job",
        });
      }
    }
    for (const s of result.shifts) {
      const { startsAt, endsAt } = autoShiftInstants(s, place.timeZone);
      const employee = byId.get(s.employeeId);
      const planned = await personBreakPlan(ctx.org, place.id, employee, startsAt, endsAt, place.timeZone);
      const shift: ShiftDemand = {
        id: newId("shf"),
        orgId: ctx.org.id,
        workplaceId: place.id,
        workplaceLabel: place.label,
        roleTitle: plan.roleTitle,
        requiredSkills: [],
        preferredSkills: [],
        requiredQualifications: [],
        startsAt,
        endsAt,
        timezone: place.timeZone,
        requiredHeadcount: 1,
        breaks: planned.plannedBreaks,
        breakPlanNote: planned.breakPlanNote,
        status: "draft",
        revision: 1,
        createdBy: ctx.user.id,
        createdAt: now(),
        updatedAt: now(),
      };
      state.shiftDemands!.unshift(shift);
      state.shiftAssignments!.unshift({
        id: newId("asn"),
        orgId: ctx.org.id,
        shiftId: shift.id,
        employeeId: s.employeeId,
        startsAt,
        endsAt,
        status: "proposed",
        version: 1,
        ...planned,
        createdAt: now(),
        updatedAt: now(),
      });
    }
    workforceAudit(ctx.org.id, ctx.user.id, "roster.auto_rostered", place.id, `${input.weekMonday}: ${fills.length} people on open shifts, ${result.shifts.length} new draft shifts`);
    commit();
    revalidatePath("/employer/roster");
    revalidatePath("/candidate/employee");
    return { created: result.shifts.length, filled: fills.length, uncovered: result.uncovered.length + gaps.length, short: result.people.filter((p) => p.shortMinutes > 0).length };
  });
}

/** Publish every draft shift in the week at one workspace. Each person gets one notification. */
export async function publishRosterWeek(input: { weekMonday: string; workplaceId?: string }): Promise<ActionResult<{ published: number; notified: number }>> {
  return run(async () => {
    const ctx = await requireEmployer("roster:publish");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.weekMonday)) throw new UserFacingError("Choose a week.");
    const place = rosterWorkplace(ctx.org, input.workplaceId);
    const state = wf();
    const weekEnd = addDaysToDate(input.weekMonday, 6);
    const drafts = (state.shiftDemands ?? []).filter((s) => {
      if (s.orgId !== ctx.org.id || s.status !== "draft" || s.workplaceId !== place.id) return false;
      const day = zonedParts(s.startsAt, s.timezone || place.timeZone).date;
      return day >= input.weekMonday && day <= weekEnd;
    });
    if (!drafts.length) throw new UserFacingError("There are no draft shifts to publish this week.");
    const ids = new Set(drafts.map((s) => s.id));
    for (const s of drafts) {
      s.status = "published";
      s.revision++;
      s.updatedAt = now();
    }
    queueGapAlerts(state, ctx.org.id, { assignmentStatuses: ["proposed", "accepted", "confirmed"] });
    const perPerson = new Map<string, number>();
    for (const a of state.shiftAssignments ?? []) {
      if (!ids.has(a.shiftId) || a.status === "declined" || a.status === "withdrawn") continue;
      perPerson.set(a.employeeId, (perPerson.get(a.employeeId) ?? 0) + 1);
    }
    for (const [employeeId, count] of perPerson) {
      const emp = findEmployee(ctx.org.id, employeeId);
      if (!emp) continue;
      await emitEmployeeNotification(emp, {
        kind: "roster",
        title: `Roster published: ${count} shift${count === 1 ? "" : "s"} week of ${input.weekMonday}`,
        body: `${place.label} · Open your schedule to see your shifts and accept them.`,
        href: employeeScheduleHref({ employment: emp.id, week: input.weekMonday }),
        section: "my_job",
        actionRequired: true,
        sourceKey: `roster:week:${place.id}:${input.weekMonday}`,
        idempotencyKey: recipientIdempotencyKey(`roster.week_published:${place.id}:${input.weekMonday}:${drafts.map((d) => d.revision).join(".")}`, emp.userId ?? emp.id),
      });
    }
    await recordWorkplaceAudit({
      orgId: ctx.org.id,
      actorId: ctx.user.id,
      action: "roster.week_published",
      targetType: "workforce",
      targetId: place.id,
      detail: `${input.weekMonday}: ${drafts.length} shifts`,
      idempotencyKey: `audit:roster.week_published:${place.id}:${input.weekMonday}:${now()}`,
    });
    commit();
    revalidatePath("/employer/roster");
    revalidatePath("/candidate/employee");
    return { published: drafts.length, notified: perPerson.size };
  });
}

/** Remove every unpublished shift in the week at one workspace, so the auto-roster can be run again. */
export async function clearDraftRosterWeek(input: { weekMonday: string; workplaceId?: string }): Promise<ActionResult<{ removed: number }>> {
  return run(async () => {
    const ctx = await requireEmployer("roster:edit");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.weekMonday)) throw new UserFacingError("Choose a week.");
    const place = rosterWorkplace(ctx.org, input.workplaceId);
    const state = wf();
    const weekEnd = addDaysToDate(input.weekMonday, 6);
    const ids = new Set(
      (state.shiftDemands ?? [])
        .filter((s) => {
          if (s.orgId !== ctx.org.id || s.status !== "draft" || s.workplaceId !== place.id) return false;
          const day = zonedParts(s.startsAt, s.timezone || place.timeZone).date;
          return day >= input.weekMonday && day <= weekEnd;
        })
        .map((s) => s.id),
    );
    state.shiftDemands = (state.shiftDemands ?? []).filter((s) => !ids.has(s.id));
    state.shiftAssignments = (state.shiftAssignments ?? []).filter((a) => !ids.has(a.shiftId));
    workforceAudit(ctx.org.id, ctx.user.id, "roster.draft_week_cleared", place.id, `${input.weekMonday}: ${ids.size} shifts`);
    commit();
    revalidatePath("/employer/roster");
    return { removed: ids.size };
  });
}

/** The signed-in person's published shifts from yesterday on, for the phone app and the website. */
export async function myUpcomingShifts(): Promise<
  ActionResult<{
    shifts: {
      assignmentId: string;
      employmentId: string;
      orgName: string;
      workplaceLabel: string;
      roleTitle: string;
      startsAt: string;
      endsAt: string;
      timezone: string;
      status: string;
      paidMinutes: number;
      unpaidBreakMinutes: number;
      paidBreakMinutes: number;
      /** True until 24 hours before the start. */
      canCancel: boolean;
      /** Picked up or accepted, waiting for the employer. */
      waitingForApproval: boolean;
    }[];
  }>
> {
  return run(async () => {
    const session = await getSessionUser();
    if (!session) throw new UserFacingError("Sign in required.");
    const { breakTotals } = await import("@/lib/workforce/break-totals");
    const state = wf();
    const mine = (state.employees ?? []).filter(
      (e) => (e.userId === session.user.id || (session.user.candidateId && e.candidateId === session.user.candidateId)) && e.status !== "ended" && e.status !== "inactive",
    );
    const from = Date.now() - 24 * 3_600_000;
    const to = Date.now() + 60 * 24 * 3_600_000;
    const shifts = [];
    for (const e of mine) {
      const org = state.organisations.find((o) => o.id === e.orgId);
      for (const a of state.shiftAssignments ?? []) {
        if (a.employeeId !== e.id || a.status === "declined" || a.status === "withdrawn") continue;
        const shift = state.shiftDemands?.find((s) => s.id === a.shiftId);
        if (!shift || shift.status !== "published") continue;
        const t = new Date(a.startsAt).getTime();
        if (t < from || t > to) continue;
        const totals = breakTotals(a.plannedBreaks ?? [], a.startsAt, a.endsAt);
        shifts.push({
          assignmentId: a.id,
          employmentId: e.id,
          orgName: org?.name ?? "Employer",
          workplaceLabel: shift.workplaceLabel,
          roleTitle: shift.roleTitle,
          startsAt: a.startsAt,
          endsAt: a.endsAt,
          timezone: shift.timezone,
          status: a.status,
          paidMinutes: totals.paidWorkMinutes,
          unpaidBreakMinutes: totals.unpaidBreakMinutes,
          paidBreakMinutes: totals.paidBreakMinutes,
          canCancel: t - Date.now() >= (await shiftRulesFor(state, shift.orgId, shift.workplaceId)).cancelCutoffHours * 3_600_000,
          waitingForApproval: a.status === "accepted",
        });
      }
    }
    shifts.sort((x, y) => x.startsAt.localeCompare(y.startsAt));
    return { shifts };
  });
}

/* ───────────────── Cancel a shift · pick up shifts · over 38 hours ───────────────── */

/**
 * Cancel cutoff and weekly approval line for a workplace, set in Staff needed.
 * Defaults: cancel up to 24 hours before; picking up past 38 paid hours a week needs approval.
 */
async function shiftRulesFor(state: ReturnType<typeof wf>, orgId: string, workplaceId: string) {
  const { shiftRulesOf } = await import("@/lib/workforce/auto-roster");
  const org = state.organisations.find((o) => o.id === orgId);
  return shiftRulesOf(org?.settings.staffingPlans?.[workplaceId]);
}
const LIVE_STATUSES = new Set(["proposed", "accepted", "confirmed"]);

function ownsEmployee(e: Employee, session: { user: { id: string; candidateId?: string } }) {
  return e.userId === session.user.id || Boolean(session.user.candidateId && e.candidateId === session.user.candidateId);
}

/** Paid minutes this person already has in the local week of `iso` (unpaid meals taken out). */
async function weekPaidMinutes(state: ReturnType<typeof wf>, employeeId: string, iso: string, timeZone: string) {
  const { breakTotals } = await import("@/lib/workforce/break-totals");
  const monday = weekMondayParam(iso, timeZone);
  let total = 0;
  for (const a of state.shiftAssignments ?? []) {
    if (a.employeeId !== employeeId || !LIVE_STATUSES.has(a.status)) continue;
    const shift = state.shiftDemands?.find((s) => s.id === a.shiftId);
    if (!shift || shift.status === "cancelled") continue;
    if (weekMondayParam(a.startsAt, timeZone) !== monday) continue;
    total += breakTotals(a.plannedBreaks ?? [], a.startsAt, a.endsAt).paidWorkMinutes;
  }
  return total;
}

/** The longest stretch of a published, future shift that still needs someone. */
function openStretch(state: ReturnType<typeof wf>, shift: ShiftDemand, byShift?: Map<string, ShiftAssignment[]>) {
  if (shift.status !== "published" || new Date(shift.startsAt).getTime() <= Date.now()) return null;
  const live = (byShift ? byShift.get(shift.id) ?? [] : (state.shiftAssignments ?? []).filter((a) => a.shiftId === shift.id)).filter((a) => LIVE_STATUSES.has(a.status));
  const { gaps } = computeCoverage(shift, live);
  if (!gaps.length) return null;
  return [...gaps].sort((x, y) => new Date(y.endsAt).getTime() - new Date(y.startsAt).getTime() - (new Date(x.endsAt).getTime() - new Date(x.startsAt).getTime()))[0]!;
}

/** Whether this person can pick up this stretch, and whether it needs approval. */
async function pickupCheck(state: ReturnType<typeof wf>, employee: Employee, shift: ShiftDemand, stretch: { startsAt: string; endsAt: string }) {
  const { freeWindows } = await import("@/lib/workforce/auto-roster");
  const { breakTotals } = await import("@/lib/workforce/break-totals");
  if (employee.orgId !== shift.orgId) return { ok: false as const, reason: "Not your workplace." };
  if (employee.status !== "active") return { ok: false as const, reason: "Your employment isn't active." };
  if (employee.workplaceIds.length && !employee.workplaceIds.includes(shift.workplaceId)) return { ok: false as const, reason: "This shift is at another workspace." };
  const mine = (state.shiftAssignments ?? []).filter((a) => a.employeeId === employee.id && LIVE_STATUSES.has(a.status));
  if (mine.some((a) => a.shiftId === shift.id)) return { ok: false as const, reason: "You're already on this shift." };
  if (mine.some((a) => a.startsAt < stretch.endsAt && stretch.startsAt < a.endsAt && state.shiftDemands?.find((s) => s.id === a.shiftId)?.status !== "cancelled")) {
    return { ok: false as const, reason: "You already work at that time." };
  }
  const tz = shift.timezone || "Australia/Sydney";
  const s = zonedParts(stretch.startsAt, tz);
  const e = zonedParts(stretch.endsAt, tz);
  const endMin = e.date === s.date ? e.minutes : 1440;
  const weekday = (["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const)[s.weekday]!;
  const free = freeWindows(
    { id: employee.id, name: employee.fullName, status: employee.status, startDate: employee.startDate, endDate: employee.endDate, workplaceIds: employee.workplaceIds, availability: employee.availability, leave: employee.leave },
    s.date,
    weekday,
    s.minutes,
    endMin,
    tz,
  );
  if (!(free.length === 1 && free[0]![0] === s.minutes && free[0]![1] === endMin)) return { ok: false as const, reason: "You marked yourself unavailable then." };
  const planned = await personBreakPlan(
    state.organisations.find((o) => o.id === shift.orgId)!,
    shift.workplaceId,
    employee,
    stretch.startsAt,
    stretch.endsAt,
    tz,
  );
  const paid = breakTotals(planned.plannedBreaks, stretch.startsAt, stretch.endsAt).paidWorkMinutes;
  const before = await weekPaidMinutes(state, employee.id, stretch.startsAt, tz);
  const after = before + paid;
  if (employee.maxWeeklyHours != null && after > employee.maxWeeklyHours * 60) {
    return { ok: false as const, reason: `This would take you past your ${employee.maxWeeklyHours}h weekly maximum.` };
  }
  const rules = await shiftRulesFor(state, shift.orgId, shift.workplaceId);
  return { ok: true as const, planned, paid, weekAfter: after, needsApproval: after > rules.weeklyApprovalHours * 60, approvalHours: rules.weeklyApprovalHours };
}

/** Tell everyone who could take an open shift that it's available. */
async function announceOpenShift(state: ReturnType<typeof wf>, shift: ShiftDemand, exceptEmployeeId?: string) {
  const stretch = openStretch(state, shift);
  if (!stretch) return 0;
  const tz = shift.timezone || "Australia/Sydney";
  let sent = 0;
  for (const emp of state.employees ?? []) {
    if (emp.orgId !== shift.orgId || emp.id === exceptEmployeeId) continue;
    const check = await pickupCheck(state, emp, shift, stretch);
    if (!check.ok) continue;
    await emitEmployeeNotification(emp, {
      kind: "roster",
      title: `Shift available to pick up: ${new Date(stretch.startsAt).toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short", timeZone: tz })}`,
      body: `${shift.workplaceLabel} · ${shift.roleTitle} · ${new Date(stretch.startsAt).toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit", timeZone: tz })}–${new Date(stretch.endsAt).toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit", timeZone: tz })}. First to pick it up gets it.`,
      href: `/candidate/employee?employment=${emp.id}&view=pickup`,
      section: "my_job",
      actionRequired: false,
      sourceKey: `roster:pickup:${shift.id}`,
      idempotencyKey: recipientIdempotencyKey(`roster.pickup_open:${shift.id}@r${shift.revision}:${stretch.startsAt}`, emp.userId ?? emp.id),
    });
    sent++;
  }
  return sent;
}

/**
 * Employer: take someone off a shift (to swap in someone else). Their place opens up.
 * If the shift is already published they're told they're no longer on it; drafts were
 * never sent, so nobody is told. Roster timesheets not yet in a pay run go back.
 */
export async function removeFromShift(input: { assignmentId: string; expectedVersion?: number }): Promise<ActionResult<{ shiftId: string }>> {
  return run(async () => {
    const ctx = await requireEmployer("roster:edit");
    const state = wf();
    const a = (state.shiftAssignments ?? []).find((x) => x.id === input.assignmentId && x.orgId === ctx.org.id);
    if (!a) throw new UserFacingError("This person isn't on the shift any more.");
    if (input.expectedVersion != null && a.version !== input.expectedVersion) throw new UserFacingError("This changed since you looked. Reload and try again.");
    if (!LIVE_STATUSES.has(a.status)) throw new UserFacingError("This person is already off the shift.");
    const shift = findShift(ctx.org.id, a.shiftId);
    const employee = findEmployee(ctx.org.id, a.employeeId);
    a.status = "withdrawn";
    a.version++;
    a.updatedAt = now();
    if (shift) {
      shift.revision++;
      shift.updatedAt = now();
    }
    for (const t of state.timesheets ?? []) {
      if (t.assignmentId !== a.id || t.source !== "roster" || t.consumedByPayRunId || t.reservedByPayRunId || t.status === "returned") continue;
      t.status = "returned";
      t.returnReason = "Taken off the shift by the employer";
      t.updatedAt = now();
      t.version++;
    }
    workforceAudit(ctx.org.id, ctx.user.id, "roster.removed_from_shift", a.id, `${employee?.fullName ?? a.employeeId} · ${a.startsAt}`);
    if (employee && shift?.status === "published") {
      const tz = shift.timezone || "Australia/Sydney";
      notifyEmployee(employee, {
        kind: "shift",
        title: "Shift change",
        body: `You're no longer on the ${shift.roleTitle} shift on ${new Date(a.startsAt).toLocaleString("en-AU", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: tz })}.`,
        href: employeeScheduleHref({ employment: employee.id }),
        section: "my_job",
      });
    }
    commit();
    revalidatePath("/employer/roster");
    revalidatePath("/candidate/employee");
    return { shiftId: a.shiftId };
  });
}

/** Staff: cancel a published shift you can't work, up to 24 hours before it starts. It opens for pick up. */
export async function cancelMyShift(input: { assignmentId: string; reason?: string }): Promise<ActionResult<{ notified: number }>> {
  return run(async () => {
    const session = await getSessionUser();
    if (!session) throw new UserFacingError("Sign in required.");
    const state = wf();
    const a = (state.shiftAssignments ?? []).find((x) => x.id === input.assignmentId);
    if (!a) throw new UserFacingError("Shift not found.");
    const employee = (state.employees ?? []).find((e) => e.id === a.employeeId);
    if (!employee || !ownsEmployee(employee, session)) throw new UserFacingError("This shift is not yours.");
    if (!LIVE_STATUSES.has(a.status)) throw new UserFacingError("This shift is already cancelled or declined.");
    const shift = state.shiftDemands?.find((s) => s.id === a.shiftId);
    if (!shift || shift.status !== "published") throw new UserFacingError("Only published shifts can be cancelled here.");
    const { cancelCutoffHours } = await shiftRulesFor(state, shift.orgId, shift.workplaceId);
    const hoursLeft = (new Date(a.startsAt).getTime() - Date.now()) / 3_600_000;
    if (hoursLeft < cancelCutoffHours) {
      throw new UserFacingError(`Shifts can only be cancelled up to ${cancelCutoffHours} hours before they start. Please contact your manager.`);
    }
    const reason = String(input.reason ?? "").trim().slice(0, 200);
    a.status = "withdrawn";
    a.version++;
    a.updatedAt = now();
    shift.revision++;
    shift.updatedAt = now();
    for (const t of state.timesheets ?? []) {
      if (t.assignmentId !== a.id || t.source !== "roster" || t.consumedByPayRunId || t.reservedByPayRunId || t.status === "returned") continue;
      t.status = "returned";
      t.returnReason = "Shift cancelled by the employee";
      t.updatedAt = now();
      t.version++;
    }
    workforceAudit(a.orgId, session.user.id, "roster.shift_cancelled_by_employee", a.id, `${a.startsAt}–${a.endsAt}${reason ? ` · ${reason}` : ""}`);
    const tz = shift.timezone || "Australia/Sydney";
    notifyOrgMembers(
      a.orgId,
      {
        kind: "shift",
        section: "workplace",
        title: `${employee.fullName} can't work a shift`,
        body: `${shift.roleTitle} · ${new Date(a.startsAt).toLocaleString("en-AU", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: tz })}${reason ? ` · "${reason}"` : ""}. It's now open for staff to pick up.`,
        href: employerScheduleHref({ shiftId: shift.id, week: weekMondayParam(shift.startsAt, tz) }),
        actionRequired: false,
      },
      { exceptUserId: session.user.id },
    );
    const notified = await announceOpenShift(state, shift, employee.id);
    commit();
    revalidatePath("/candidate/employee");
    revalidatePath("/employer/roster");
    return { notified };
  });
}

export interface PickupShiftItem {
  shiftId: string;
  employmentId: string;
  orgName: string;
  workplaceLabel: string;
  roleTitle: string;
  startsAt: string;
  endsAt: string;
  timezone: string;
  paidMinutes: number;
  /** Paid hours this week if picked up. */
  weekPaidMinutesAfter: number;
  needsApproval: boolean;
  /** This workplace's approval line, hours a week. */
  approvalHours: number;
}

/** Staff: open shifts you could pick up. */
export async function listPickupShifts(): Promise<ActionResult<{ shifts: PickupShiftItem[]; approvalHours: number }>> {
  return run(async () => {
    const session = await getSessionUser();
    if (!session) throw new UserFacingError("Sign in required.");
    const state = wf();
    const mine = (state.employees ?? []).filter((e) => ownsEmployee(e, session) && e.status === "active");
    const out: PickupShiftItem[] = [];
    const byShift = new Map<string, ShiftAssignment[]>();
    for (const a of state.shiftAssignments ?? []) byShift.set(a.shiftId, [...(byShift.get(a.shiftId) ?? []), a]);
    const nowMs = Date.now();
    for (const emp of mine) {
      const org = state.organisations.find((o) => o.id === emp.orgId);
      for (const shift of state.shiftDemands ?? []) {
        if (shift.orgId !== emp.orgId || shift.status !== "published" || new Date(shift.startsAt).getTime() <= nowMs) continue;
        const stretch = openStretch(state, shift, byShift);
        if (!stretch) continue;
        const check = await pickupCheck(state, emp, shift, stretch);
        if (!check.ok) continue;
        out.push({
          shiftId: shift.id,
          employmentId: emp.id,
          orgName: org?.name ?? "Employer",
          workplaceLabel: shift.workplaceLabel,
          roleTitle: shift.roleTitle,
          startsAt: stretch.startsAt,
          endsAt: stretch.endsAt,
          timezone: shift.timezone,
          paidMinutes: check.paid,
          weekPaidMinutesAfter: check.weekAfter,
          needsApproval: check.needsApproval,
          approvalHours: check.approvalHours,
        });
      }
    }
    out.sort((x, y) => x.startsAt.localeCompare(y.startsAt));
    const { DEFAULT_WEEKLY_APPROVAL_HOURS } = await import("@/lib/workforce/auto-roster");
    return { shifts: out, approvalHours: out[0]?.approvalHours ?? DEFAULT_WEEKLY_APPROVAL_HOURS };
  });
}

/** Staff: pick up an open shift. Over 38 hours that week, it waits for the employer's approval. */
export async function pickUpShift(input: { shiftId: string; employmentId?: string }): Promise<ActionResult<{ status: "confirmed" | "accepted"; needsApproval: boolean }>> {
  return run(async () => {
    const session = await getSessionUser();
    if (!session) throw new UserFacingError("Sign in required.");
    const state = wf();
    const shift = state.shiftDemands?.find((s) => s.id === input.shiftId);
    if (!shift) throw new UserFacingError("Shift not found.");
    const employee = (state.employees ?? []).find(
      (e) => e.orgId === shift.orgId && ownsEmployee(e, session) && (!input.employmentId || e.id === input.employmentId) && e.status === "active",
    );
    if (!employee) throw new UserFacingError("This shift isn't at your workplace.");
    const stretch = openStretch(state, shift);
    if (!stretch) throw new UserFacingError("Someone already picked up this shift.");
    const check = await pickupCheck(state, employee, shift, stretch);
    if (!check.ok) throw new UserFacingError(check.reason);
    const status = check.needsApproval ? "accepted" : "confirmed";
    const assignment: ShiftAssignment = {
      id: newId("asn"),
      orgId: shift.orgId,
      shiftId: shift.id,
      employeeId: employee.id,
      startsAt: stretch.startsAt,
      endsAt: stretch.endsAt,
      status,
      version: 1,
      ...check.planned,
      createdAt: now(),
      updatedAt: now(),
    };
    state.shiftAssignments!.unshift(assignment);
    shift.revision++;
    shift.updatedAt = now();
    if (status === "confirmed") syncTimesheetFromConfirmedAssignment(state, assignment, shift, session.user.id);
    workforceAudit(shift.orgId, session.user.id, check.needsApproval ? "roster.pickup_needs_approval" : "roster.shift_picked_up", shift.id, `${employee.fullName} ${stretch.startsAt}–${stretch.endsAt}`);
    const tz = shift.timezone || "Australia/Sydney";
    const hours = (check.weekAfter / 60).toFixed(1).replace(/\.0$/, "");
    notifyOrgMembers(
      shift.orgId,
      {
        kind: "shift",
        section: "workplace",
        title: check.needsApproval ? `Approve extra hours: ${employee.fullName} (${hours}h this week)` : `${employee.fullName} picked up a shift`,
        body: `${shift.roleTitle} · ${new Date(stretch.startsAt).toLocaleString("en-AU", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: tz })}${
          check.needsApproval ? `. This takes them over ${check.approvalHours} hours this week, so it needs your approval.` : "."
        }`,
        href: employerScheduleHref({ shiftId: shift.id, assignmentId: assignment.id, week: weekMondayParam(shift.startsAt, tz) }),
        actionRequired: check.needsApproval,
      },
      { exceptUserId: session.user.id },
    );
    commit();
    revalidatePath("/candidate/employee");
    revalidatePath("/employer/roster");
    return { status, needsApproval: check.needsApproval };
  });
}

/** Employer: decline a shift someone accepted or picked up (e.g. extra hours you don't approve). It reopens for pick up. */
export async function declineAcceptedAssignment(input: { assignmentId: string; expectedVersion: number }): Promise<ActionResult<{ notified: number }>> {
  return run(async () => {
    const ctx = await requireEmployer("roster:edit");
    const state = wf();
    const a = (state.shiftAssignments ?? []).find((x) => x.id === input.assignmentId && x.orgId === ctx.org.id);
    if (!a) throw new UserFacingError("Assignment not found in this organisation.");
    if (a.version !== input.expectedVersion) throw new UserFacingError("This changed since you looked. Reload and try again.");
    if (a.status !== "accepted") throw new UserFacingError("Only shifts waiting for your approval can be declined here.");
    const shift = findShift(ctx.org.id, a.shiftId);
    const employee = findEmployee(ctx.org.id, a.employeeId);
    a.status = "withdrawn";
    a.version++;
    a.updatedAt = now();
    if (shift) {
      shift.revision++;
      shift.updatedAt = now();
    }
    workforceAudit(ctx.org.id, ctx.user.id, "roster.accepted_declined_by_employer", a.id, `${employee?.fullName ?? a.employeeId}`);
    if (employee) {
      notifyEmployee(employee, {
        kind: "shift",
        title: "Shift not approved",
        body: `${shift?.roleTitle ?? "Shift"} · ${a.startsAt.slice(0, 16).replace("T", " ")} — your manager didn't approve this shift.`,
        href: employeeScheduleHref({ employment: employee.id }),
        section: "my_job",
      });
    }
    const notified = shift ? await announceOpenShift(state, shift, a.employeeId) : 0;
    commit();
    revalidatePath("/employer/roster");
    revalidatePath("/candidate/employee");
    return { notified };
  });
}
