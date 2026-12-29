"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getSessionUser, requireEmployer } from "@/server/auth/session";
import { commit } from "@/server/demo/store";
import { dataMode, getWorkforceRepo } from "@/server/db";
import { listEmploymentsForUser, loadOrganisationBrief } from "@/server/queries/workplace";
import { newId } from "@/server/util/ids";
import { run as runAction, UserFacingError, type ActionResult } from "./result";
import { withLivePayrollSession } from "@/server/payroll/live-workspace";

async function run<T>(fn: () => Promise<T> | T): Promise<ActionResult<T>> {
  return runAction(() => withLivePayrollSession(fn));
}
import {
  clearWorkplaceNotificationSource,
  emitEmployeeNotification,
  emitWorkplaceOrgNotify,
  recordWorkplaceAudit,
} from "@/server/services/workplace-notify";
import {
  attendanceCorrectionSourceKey,
  timesheetSourceKey,
} from "@/lib/notifications/idempotency";
import {
  completedIntervalForClockOutEvent,
  completedIntervalFromEvents,
  completedSessionForClockOutEvent,
  deriveAttendanceState,
  lastCompletedSessionEvents,
  validateAttendanceOp,
} from "@/lib/workforce/attendance";
import { findOpenTimesheetForAssignment, mergeAttendanceOntoTimesheet } from "@/lib/workforce/payable-time";
import { bestGeofenceMatch, fencesForEmployee, outsideMessage, type GeofenceResult } from "@/lib/workforce/geofence";
import { clockMethodFor } from "@/lib/workforce/clock-kiosk";
import { verifyKioskScan } from "@/server/clock-kiosk";
import type { AttendanceCorrection, AttendanceEvent, Employee, Timesheet } from "@/lib/domain/workforce";
import { employerTimesheetsHref, weekMondayParam } from "@/lib/workforce/workplace-hrefs";

const now = () => new Date().toISOString();

type ClockOutTimesheetResult = {
  timesheet: Timesheet | null;
  /** True when this call created/changed a payable row that should notify managers. */
  notifySubmission: boolean;
  invalidatedPayRunId?: string;
  /** Consumed payroll — need a linked correction instead of mutating. */
  requiresCorrection?: boolean;
};

const isoInstant = z.string().refine((v) => !Number.isNaN(new Date(v).getTime()), "Invalid time.");

const eventInput = z.object({
  clientOpId: z.string().min(8).max(80),
  kind: z.enum(["clock_in", "clock_out", "break_start", "break_end"]),
  deviceAt: isoInstant,
  employmentId: z.string().min(1).optional(),
  employeeId: z.string().min(1).optional(),
  assignmentId: z.string().min(1).optional(),
  workplaceId: z.string().min(1).optional(),
  breakPaid: z.boolean().optional(),
  /** Phone position at the moment of the punch. Required where the workplace has a clock-in area. */
  location: z
    .object({
      latitude: z.number().min(-90).max(90),
      longitude: z.number().min(-180).max(180),
      accuracyM: z.number().min(0).max(100_000),
    })
    .optional(),
  /** Why the phone gave no position (permission denied, unavailable, timeout). */
  locationError: z.string().max(80).optional(),
  /** Code scanned from the workplace's clock-in tablet. */
  kioskCode: z.string().min(10).max(400).optional(),
});

const correctionInput = z.object({
  /** Stable client id for exactly-once retries; generated server-side when omitted. */
  id: z.string().min(8).max(80).optional(),
  employmentId: z.string().min(1).optional(),
  employeeId: z.string().min(1).optional(),
  reason: z.string().trim().min(3).max(500),
  proposedStartsAt: isoInstant.optional(),
  proposedEndsAt: isoInstant.optional(),
  relatedEventIds: z.array(z.string()).optional(),
  relatedTimesheetId: z.string().optional(),
});

function assignmentIdOf(e: AttendanceEvent): string | undefined {
  return e.assignmentId ?? e.shiftAssignmentId;
}

function isLiveEmployment(employee: Employee): boolean {
  return employee.status === "active";
}

/**
 * Resolve the employment the actor may clock for.
 * Demo and supabase both go through listEmploymentsForUser / WorkforceRepo —
 * never reads db()/wf() under APP_DATA_MODE=supabase.
 */
async function findEmployeeForActor(args: { sessionUserId: string; employmentId?: string; employeeId?: string; asManager: boolean; orgId?: string }): Promise<Employee> {
  const id = args.employmentId ?? args.employeeId;
  let employee: Employee | undefined;

  if (args.asManager) {
    if (!args.orgId) throw new UserFacingError("That employee belongs to a different organisation.");
    const repo = getWorkforceRepo();
    if (id) {
      employee = (await repo.getEmployee(args.orgId, id)) ?? undefined;
    }
    if (!employee) throw new UserFacingError("Employee record not found.");
    if (employee.orgId !== args.orgId) throw new UserFacingError("That employee belongs to a different organisation.");
  } else {
    const mine = await listEmploymentsForUser(args.sessionUserId);
    if (id) {
      employee = mine.find((e) => e.id === id);
    } else {
      employee = mine.find((e) => isLiveEmployment(e));
    }
    if (!employee) throw new UserFacingError("Employee record not found.");
    if (employee.userId !== args.sessionUserId) {
      throw new UserFacingError("You can only clock for your own employment.");
    }
  }

  if (!isLiveEmployment(employee)) {
    throw new UserFacingError("This employment is closed — clock actions are unavailable.");
  }
  return employee;
}

/** Marks a reserved pay run needs_recalculation via WorkforceRepo (demo + supabase). */
async function invalidateReservedPayRun(orgId: string, payRunId: string | undefined, at: string) {
  if (!payRunId) return;
  await getWorkforceRepo().markPayRunNeedsRecalculation(orgId, payRunId, at);
}

async function buildSubmittedTimesheetFromClockOut(args: {
  employee: Employee;
  events: AttendanceEvent[];
  actorId: string;
  assignmentId?: string;
  workplaceId?: string;
  /** When set (idempotent retry), reconcile this clock_out’s session only. */
  clockOutEventId?: string;
}): Promise<ClockOutTimesheetResult> {
  const repo = getWorkforceRepo();
  const interval = args.clockOutEventId ? completedIntervalForClockOutEvent(args.events, args.clockOutEventId) : completedIntervalFromEvents(args.events);
  if (!interval) return { timesheet: null, notifySubmission: false };

  const assignments = await repo.listShiftAssignments(args.employee.orgId, { employeeId: args.employee.id });
  const assignment =
    (args.assignmentId ? assignments.find((a) => a.id === args.assignmentId) : undefined) ??
    assignments.find(
      (a) => a.status === "confirmed" && new Date(a.startsAt).getTime() <= new Date(interval.startsAt).getTime() && new Date(interval.endsAt).getTime() <= new Date(a.endsAt).getTime() + 4 * 3_600_000,
    );
  const demand = assignment ? await repo.getShiftDemand(args.employee.orgId, assignment.shiftId) : null;

  // Workplace labels from shift demand, else org brief (demo store or trusted supabase read).
  const org = await loadOrganisationBrief(args.employee.orgId);
  const workplace = args.workplaceId ?? demand?.workplaceId ?? args.employee.workplaceIds[0];
  const workplaceLabel = demand?.workplaceLabel ?? org?.workplaces?.find((w) => w.id === workplace)?.label ?? args.employee.roleTitle;
  const timezone = demand?.timezone ?? org?.settings?.timezone ?? "Australia/Sydney";

  const timesheets = await repo.listTimesheets(args.employee.orgId, { employeeId: args.employee.id });
  const unpaidBreakMinutes = interval.breaks.filter((b) => !b.paid).reduce((sum, b) => sum + Math.max(0, (new Date(b.endsAt).getTime() - new Date(b.startsAt).getTime()) / 60_000), 0);

  // Canonical payable row: open timesheet for this assignment regardless of source (roster OR attendance).
  const existing =
    (assignment
      ? findOpenTimesheetForAssignment(timesheets, {
          employeeId: args.employee.id,
          assignmentId: assignment.id,
        })
      : undefined) ??
    timesheets.find((t) => t.source === "attendance" && !t.consumedByPayRunId && t.status !== "returned" && Math.abs(new Date(t.startsAt).getTime() - new Date(interval.startsAt).getTime()) < 60_000);

  const at = now();
  if (existing) {
    const merged = mergeAttendanceOntoTimesheet(existing, {
      startsAt: interval.startsAt,
      endsAt: interval.endsAt,
      breaks: interval.breaks,
      unpaidBreakMinutes: unpaidBreakMinutes || undefined,
      attendanceEventIds: interval.eventIds,
      actorId: args.actorId,
      now: at,
      source: "attendance",
    });
    if (merged.outcome === "blocked_consumed") {
      return { timesheet: existing, notifySubmission: false, requiresCorrection: true };
    }
    const updated: Timesheet = {
      ...merged.timesheet,
      assignmentId: assignment?.id ?? merged.timesheet.assignmentId,
      shiftId: assignment?.shiftId ?? merged.timesheet.shiftId,
      workplaceLabel,
      timezone,
    };
    if (merged.outcome === "unchanged_evidence" && updated.version === existing.version) {
      return { timesheet: existing, notifySubmission: false };
    }
    const saved = await repo.upsertTimesheet(updated, { expectedVersion: existing.version });
    if (merged.invalidatedPayRunId) {
      await invalidateReservedPayRun(args.employee.orgId, merged.invalidatedPayRunId, at);
      await recordWorkplaceAudit({
        orgId: args.employee.orgId,
        actorId: args.actorId,
        action: "payrun.needs_recalculation",
        targetType: "workforce",
        targetId: merged.invalidatedPayRunId,
        detail: `timesheet ${saved.id} payable inputs changed after reservation`,
        idempotencyKey: `audit:payrun.needs_recalculation:${merged.invalidatedPayRunId}:${saved.id}`,
      });
    }
    if (merged.outcome === "approval_revoked") {
      await recordWorkplaceAudit({
        orgId: args.employee.orgId,
        actorId: args.actorId,
        action: "timesheet.approval_revoked",
        targetType: "workforce",
        targetId: saved.id,
        detail: `payable inputs changed; prior approval retained as snapshot`,
        idempotencyKey: `audit:timesheet.approval_revoked:${saved.id}:${saved.version}`,
      });
    }
    const notifySubmission = merged.outcome === "updated" || merged.outcome === "approval_revoked" || merged.outcome === "blocked_reserved_applied";
    return { timesheet: saved, notifySubmission, invalidatedPayRunId: merged.invalidatedPayRunId };
  }

  const ts: Timesheet = {
    id: newId("tsh"),
    orgId: args.employee.orgId,
    employeeId: args.employee.id,
    shiftId: assignment?.shiftId,
    assignmentId: assignment?.id,
    source: "attendance",
    workplaceLabel,
    roleTitle: demand?.roleTitle ?? args.employee.roleTitle,
    timezone,
    startsAt: interval.startsAt,
    endsAt: interval.endsAt,
    breaks: interval.breaks,
    unpaidBreakMinutes: unpaidBreakMinutes || undefined,
    attendanceEventIds: interval.eventIds,
    unrostered: !assignment,
    status: "submitted",
    revision: 1,
    submittedBy: args.actorId,
    version: 1,
    createdAt: at,
    updatedAt: at,
  };
  const saved = await repo.upsertTimesheet(ts);
  return { timesheet: saved, notifySubmission: true };
}

/** Ensure clock-out has a payable timesheet — used on first write and idempotent retry. */
async function ensureClockOutTimesheet(args: {
  employee: Employee;
  events: AttendanceEvent[];
  actorId: string;
  assignmentId?: string;
  workplaceId?: string;
  asManager: boolean;
  owned: boolean;
  /** Skip duplicate audit/notify when retrying an already-reconciled sheet. */
  quiet?: boolean;
  clockOutEventId?: string;
}): Promise<{ timesheetId?: string; requiresCorrection?: boolean }> {
  const result = await buildSubmittedTimesheetFromClockOut(args);
  if (result.requiresCorrection) {
    throw new UserFacingError("This shift’s hours are already in a finalised pay run. Submit an attendance correction linked to that timesheet instead of changing the original.");
  }
  if (!result.timesheet) {
    throw new UserFacingError("Clock-out saved, but payable hours could not be built from the punch pair. Retry when online.");
  }
  if (result.notifySubmission && !args.quiet) {
    const tsId = result.timesheet!.id;
    await recordWorkplaceAudit({
      orgId: args.employee.orgId,
      actorId: args.actorId,
      action: "timesheet.submitted",
      targetType: "workforce",
      targetId: tsId,
      detail: `${args.employee.fullName} via attendance`,
      idempotencyKey: `audit:timesheet.submitted:${tsId}`,
    });
    if (!args.asManager || args.owned) {
      await emitWorkplaceOrgNotify({
        orgId: args.employee.orgId,
        exceptUserId: args.actorId,
        entry: {
          kind: "payroll",
          section: "workplace",
          title: `Timesheet submitted: ${args.employee.fullName}`,
          body: `${result.timesheet!.workplaceLabel} · ${result.timesheet!.startsAt.slice(0, 10)} · from clock punches (not yet approved)`,
          href: employerTimesheetsHref({
            employeeId: args.employee.id,
            timesheetId: tsId,
            week: weekMondayParam(result.timesheet!.startsAt),
          }),
          actionRequired: true,
          sourceKey: timesheetSourceKey(tsId),
          idempotencyKey: `timesheet.submitted:${tsId}:mgr`,
        },
      });
    }
  }
  return { timesheetId: result.timesheet.id, requiresCorrection: result.requiresCorrection };
}

/** What is kept about the phone's position for a punch (attendance_events.metadata.geo). */
export type ClockGeoEvidence =
  | (GeofenceResult & { latitude: number; longitude: number })
  | { status: "manager_entry" | "not_required" | "no_location"; reason?: string; accuracyM?: number; latitude?: number; longitude?: number }
  | {
      /** Scanned the code on a clock-in tablet. */
      status: "kiosk";
      kioskId: string;
      kioskLabel: string;
      workplaceId: string;
      /** What the phone's GPS said at the same moment (a second check). */
      locationStatus: GeofenceResult["status"] | "no_location" | "not_required";
      distanceM?: number;
      accuracyM?: number;
      latitude?: number;
      longitude?: number;
    };

/**
 * Enforce the workplace clock-in area for clock in and clock out.
 * - Outside the area: refused with a plain reason.
 * - No position from the phone: refused, with how to fix it.
 * - Vague position: accepted and kept as "uncertain" so the timesheet shows up for review.
 * Manager-entered punches are not location checked and are marked as such.
 */
async function checkClockLocation(args: {
  employee: Employee;
  kind: "clock_in" | "clock_out" | "break_start" | "break_end";
  asManager: boolean;
  workplaceId?: string;
  location?: { latitude: number; longitude: number; accuracyM: number };
  locationError?: string;
  kioskCode?: string;
}): Promise<ClockGeoEvidence | undefined> {
  const round = (n: number) => Math.round(n * 1e5) / 1e5;
  const where = args.location ? { latitude: round(args.location.latitude), longitude: round(args.location.longitude), accuracyM: Math.round(args.location.accuracyM) } : {};
  if (args.asManager) return { status: "manager_entry", ...where };
  const enforced = args.kind === "clock_in" || args.kind === "clock_out";
  const org = await loadOrganisationBrief(args.employee.orgId);
  const fences = fencesForEmployee(org?.workplaces ?? [], args.employee.workplaceIds ?? [], args.workplaceId);
  const method = clockMethodFor(org?.settings.clockKiosk, args.employee.workplaceIds ?? [], args.workplaceId);
  if (args.kioskCode) {
    // Standing at the tablet is the proof. The phone's GPS is kept as a second check.
    const kiosk = await verifyKioskScan({ code: args.kioskCode, orgId: args.employee.orgId, workplaceIds: args.employee.workplaceIds ?? [] });
    const atTablet = fences.filter((f) => f.workplaceId === kiosk.workplaceId);
    const geo = args.location && atTablet.length ? bestGeofenceMatch(atTablet, { ...args.location }) : undefined;
    return {
      status: "kiosk",
      kioskId: kiosk.deviceId,
      kioskLabel: kiosk.label,
      workplaceId: kiosk.workplaceId,
      locationStatus: geo?.status ?? (args.location ? "not_required" : "no_location"),
      ...(geo ? { distanceM: geo.distanceM } : {}),
      ...where,
    };
  }
  if (enforced && method === "scan") throw new UserFacingError("Scan the code on the shop tablet to clock in or out. Tap “Scan QR code” in the app.");
  if (!fences.length) return args.location ? { status: "not_required", ...where } : undefined;
  if (!args.location) {
    if (!enforced) return { status: "no_location", reason: args.locationError };
    throw new UserFacingError(
      args.locationError === "permission_denied"
        ? "Location is turned off for Matchbase. Allow location in your phone's settings, then try again. Clocking only works at the venue."
        : "We couldn't get your location. Move near a window or outside the entrance and try again.",
    );
  }
  const result = bestGeofenceMatch(fences, { ...args.location })!;
  if (enforced && result.status === "outside") throw new UserFacingError(outsideMessage(result));
  return { ...result, latitude: round(args.location.latitude), longitude: round(args.location.longitude) };
}

/**
 * Record a clock/break punch. Employee self OR manager with timesheets:approve.
 * Idempotent on (orgId, clientOpId). Never claims offline-queued as saved until ok.
 */
export async function recordAttendanceEvent(input: z.infer<typeof eventInput>): Promise<ActionResult<{ eventId: string; sessionState: string; timesheetId?: string; idempotent?: boolean }>> {
  return run(async () => {
    const parsed = eventInput.safeParse(input);
    if (!parsed.success) throw new UserFacingError(parsed.error.issues[0]?.message ?? "Check the attendance details.");
    const v = parsed.data;
    const session = await getSessionUser();
    if (!session) throw new UserFacingError("Sign in to sync");

    const targetId = v.employmentId ?? v.employeeId;
    const mine = await listEmploymentsForUser(session.user.id);
    const owned = targetId ? mine.find((e) => e.id === targetId && e.userId === session.user.id) : mine.find((e) => e.userId === session.user.id && isLiveEmployment(e));

    let asManager = false;
    let orgId: string | undefined;
    if (!owned) {
      // Only managers use timesheets:approve — never call requireEmployer for self (it redirects).
      const ctx = await requireEmployer("timesheets:approve");
      asManager = true;
      orgId = ctx.org.id;
    }

    const employee = await findEmployeeForActor({
      sessionUserId: session.user.id,
      employmentId: v.employmentId ?? owned?.id,
      employeeId: v.employeeId,
      asManager,
      orgId,
    });

    const repo = getWorkforceRepo();
    const prior = await repo.listAttendanceEvents(employee.orgId, { employeeId: employee.id });
    const existing = prior.find((e) => e.clientOpId === v.clientOpId);

    // Idempotent retry: event may already exist while timesheet reconciliation failed earlier.
    // Resume missing steps with the same clientOpId — never claim success without payable completion on clock_out.
    if (existing) {
      let timesheetId: string | undefined;
      if (v.kind === "clock_out") {
        const all = prior;
        const sessionEvents = completedSessionForClockOutEvent(all, existing.id);
        const assignmentHint = v.assignmentId ?? existing.assignmentId ?? sessionEvents.map(assignmentIdOf).find(Boolean) ?? lastCompletedSessionEvents(all).map(assignmentIdOf).find(Boolean);
        const ensured = await ensureClockOutTimesheet({
          employee,
          events: all,
          actorId: session.user.id,
          assignmentId: assignmentHint,
          workplaceId: v.workplaceId ?? existing.workplaceId,
          asManager,
          owned: !!owned,
          quiet: true,
          clockOutEventId: existing.id,
        });
        timesheetId = ensured.timesheetId;
      }
      if (dataMode() === "demo") commit();
      revalidatePath("/candidate/employee");
      revalidatePath("/employer/payroll/timesheets");
      revalidatePath("/employer/roster");
      const sessionState = deriveAttendanceState(prior);
      return { eventId: existing.id, sessionState, timesheetId, idempotent: true };
    }

    const stateNow = deriveAttendanceState(prior);
    const valid = validateAttendanceOp(stateNow, v.kind);
    if (!valid.ok) throw new UserFacingError(valid.error);

    const geo = await checkClockLocation({ employee, kind: v.kind, asManager, workplaceId: v.workplaceId, location: v.location, locationError: v.locationError, kioskCode: v.kioskCode });

    const received = now();
    const event: AttendanceEvent = {
      id: newId("att"),
      orgId: employee.orgId,
      employeeId: employee.id,
      kind: v.kind,
      clientOpId: v.clientOpId,
      deviceAt: v.deviceAt,
      serverReceivedAt: received,
      workplaceId: v.workplaceId ?? (geo?.status === "kiosk" ? geo.workplaceId : undefined),
      assignmentId: v.assignmentId,
      breakPaid: v.breakPaid,
      recordedBy: session.user.id,
      metadata: geo ? { geo } : undefined,
      createdAt: received,
    };
    const saved = await repo.insertAttendanceEvent(event);

    let timesheetId: string | undefined;
    if (v.kind === "clock_out") {
      const all = [...prior, saved];
      const sessionEvents = completedSessionForClockOutEvent(all, saved.id);
      const assignmentHint = v.assignmentId ?? sessionEvents.map(assignmentIdOf).find(Boolean);
      try {
        const ensured = await ensureClockOutTimesheet({
          employee,
          events: all,
          actorId: session.user.id,
          assignmentId: assignmentHint,
          workplaceId: v.workplaceId,
          asManager,
          owned: !!owned,
          clockOutEventId: saved.id,
        });
        timesheetId = ensured.timesheetId;
      } catch (err) {
        // Attendance evidence is already durable. Surface failure so the client retries
        // reconciliation with the same clientOpId rather than reporting full success.
        if (dataMode() === "demo") commit();
        throw err;
      }
    }

    await recordWorkplaceAudit({
      orgId: employee.orgId,
      actorId: session.user.id,
      action: `attendance.${v.kind}`,
      targetType: "workforce",
      targetId: saved.id,
      detail: v.deviceAt,
      idempotencyKey: `audit:attendance.${v.kind}:${saved.id}`,
    });
    if (dataMode() === "demo") commit();
    revalidatePath("/candidate/employee");
    revalidatePath("/employer/payroll/timesheets");
    revalidatePath("/employer/roster");

    const sessionState = deriveAttendanceState([...prior.filter((e) => e.id !== saved.id), saved]);
    return { eventId: saved.id, sessionState, timesheetId };
  });
}

export async function requestAttendanceCorrection(input: z.infer<typeof correctionInput>): Promise<ActionResult<{ correctionId: string }>> {
  return run(async () => {
    const parsed = correctionInput.safeParse(input);
    if (!parsed.success) throw new UserFacingError(parsed.error.issues[0]?.message ?? "Check the correction details.");
    const v = parsed.data;
    const session = await getSessionUser();
    if (!session) throw new UserFacingError("Sign in required.");

    const targetId = v.employmentId ?? v.employeeId;
    const mine = await listEmploymentsForUser(session.user.id);
    const owned = targetId ? mine.find((e) => e.id === targetId && e.userId === session.user.id) : mine.find((e) => e.userId === session.user.id && e.status === "active");

    let asManager = false;
    let orgId: string | undefined;
    if (!owned) {
      const ctx = await requireEmployer("timesheets:approve");
      asManager = true;
      orgId = ctx.org.id;
    }

    const employee = await findEmployeeForActor({
      sessionUserId: session.user.id,
      employmentId: v.employmentId ?? owned?.id,
      employeeId: v.employeeId,
      asManager,
      orgId,
    });

    if (v.proposedStartsAt && v.proposedEndsAt && v.proposedEndsAt <= v.proposedStartsAt) {
      throw new UserFacingError("Proposed end must be after proposed start.");
    }

    const at = now();
    const correction: AttendanceCorrection = {
      id: v.id ?? newId("atc"),
      orgId: employee.orgId,
      employeeId: employee.id,
      reason: v.reason,
      proposedStartsAt: v.proposedStartsAt,
      proposedEndsAt: v.proposedEndsAt,
      relatedEventIds: v.relatedEventIds,
      relatedTimesheetId: v.relatedTimesheetId,
      status: "pending",
      requestedBy: session.user.id,
      createdAt: at,
      updatedAt: at,
    };
    const saved = await getWorkforceRepo().insertAttendanceCorrection(correction);
    const sourceKey = attendanceCorrectionSourceKey(saved.id);
    await recordWorkplaceAudit({
      orgId: employee.orgId,
      actorId: session.user.id,
      action: "attendance.correction_requested",
      targetType: "workforce",
      targetId: saved.id,
      detail: v.reason.slice(0, 80),
      idempotencyKey: `audit:attendance.correction_requested:${saved.id}`,
    });
    await emitWorkplaceOrgNotify({
      orgId: employee.orgId,
      exceptUserId: session.user.id,
      entry: {
        kind: "payroll",
        section: "workplace",
        title: `Attendance correction: ${employee.fullName}`,
        body: v.reason.slice(0, 140),
        href: employerTimesheetsHref({ employeeId: employee.id }),
        actionRequired: true,
        sourceKey,
        idempotencyKey: `attendance.correction_requested:${saved.id}:mgr`,
      },
    });
    if (dataMode() === "demo") commit();
    revalidatePath("/candidate/employee");
    revalidatePath("/employer/payroll/timesheets");
    return { correctionId: saved.id };
  });
}

export async function reviewAttendanceCorrection(id: string, decision: "approve" | "reject", reason = ""): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const ctx = await requireEmployer("timesheets:approve");
    const repo = getWorkforceRepo();
    const correction = await repo.getAttendanceCorrection(ctx.org.id, id);
    if (!correction) throw new UserFacingError("Correction not found.");
    if (correction.status !== "pending") throw new UserFacingError("Only a pending correction can be reviewed.");
    if (correction.requestedBy === ctx.user.id) throw new UserFacingError("You cannot review your own correction request.");

    const at = now();
    let next: AttendanceCorrection = {
      ...correction,
      status: decision === "approve" ? "approved" : "rejected",
      reviewedBy: ctx.user.id,
      reviewReason: reason || (decision === "reject" ? "Needs revision" : undefined),
      updatedAt: at,
    };

    // Approving creates a submitted timesheet from proposed times — original punches stay.
    if (decision === "approve" && next.proposedStartsAt && next.proposedEndsAt) {
      const employee = await repo.getEmployee(ctx.org.id, next.employeeId);
      // Keep the breaks they actually took when only the start or finish was wrong.
      const original = next.relatedTimesheetId ? await repo.getTimesheet(ctx.org.id, next.relatedTimesheetId).catch(() => null) : null;
      const keptBreaks = (original?.breaks ?? []).filter((b) => b.startsAt >= next.proposedStartsAt! && b.endsAt <= next.proposedEndsAt!);
      if (employee) {
        const ts: Timesheet = {
          id: newId("tsh"),
          orgId: employee.orgId,
          employeeId: employee.id,
          source: "manual",
          workplaceLabel: (ctx.org.workplaces ?? []).find((w) => employee.workplaceIds.includes(w.id))?.label ?? employee.roleTitle,
          roleTitle: employee.roleTitle,
          timezone: (ctx.org.workplaces ?? []).find((w) => employee.workplaceIds.includes(w.id))?.timezone || ctx.org.settings.timezone || "Australia/Sydney",
          startsAt: next.proposedStartsAt,
          endsAt: next.proposedEndsAt,
          breaks: keptBreaks,
          correctsTimesheetId: next.relatedTimesheetId,
          attendanceEventIds: next.relatedEventIds,
          unrostered: true,
          status: "submitted",
          revision: 1,
          submittedBy: ctx.user.id,
          version: 1,
          createdAt: at,
          updatedAt: at,
        };
        const savedTs = await repo.upsertTimesheet(ts);
        next = { ...next, relatedTimesheetId: savedTs.id };
      }
    }

    await repo.upsertAttendanceCorrection(next);

    const employeeForNotify = await repo.getEmployee(ctx.org.id, next.employeeId);
    const sourceKey = attendanceCorrectionSourceKey(next.id);
    await recordWorkplaceAudit({
      orgId: ctx.org.id,
      actorId: ctx.user.id,
      action: decision === "approve" ? "attendance.correction_approved" : "attendance.correction_rejected",
      targetType: "workforce",
      targetId: next.id,
      detail: next.reviewReason ?? "",
      idempotencyKey: `audit:attendance.correction_${decision}:${next.id}`,
    });
    if (employeeForNotify) {
      await emitEmployeeNotification(employeeForNotify, {
        kind: "payroll",
        section: "my_job",
        title: decision === "approve" ? "Your hours were fixed" : "Your request to fix hours was declined",
        body: next.reviewReason || next.reason,
        href: `/candidate/employee?employment=${next.employeeId}&view=time`,
        sourceKey,
        idempotencyKey: `attendance.correction_${decision}:${next.id}:emp`,
      });
    }
    await clearWorkplaceNotificationSource(sourceKey);
    if (dataMode() === "demo") commit();

    revalidatePath("/candidate/employee");
    revalidatePath("/employer/payroll/timesheets");
  });
}
