"use server";

import { revalidatePath } from "next/cache";
import { getSessionUser, requireEmployer } from "@/server/auth/session";
import { commit } from "@/server/demo/store";
import { dataMode, getWorkforceRepo, isStorageError } from "@/server/db";
import { listEmploymentsForUser } from "@/server/queries/workplace";
import { newId } from "@/server/util/ids";
import { run as runAction, UserFacingError, type ActionResult } from "./result";
import { withLivePayrollSession } from "@/server/payroll/live-workspace";

async function run<T>(fn: () => Promise<T> | T): Promise<ActionResult<T>> {
  return runAction(() => withLivePayrollSession(fn));
}
import {
  queueGapAlerts,
  syncTimesheetFromConfirmedAssignment,
  voidRosterTimesheetsForShift,
  wf,
  workforceAudit,
} from "@/server/services/workforce";
import {
  clearWorkplaceNotificationSource,
  emitEmployeeNotification,
  emitWorkplaceOrgNotify,
  recordWorkplaceAudit,
} from "@/server/services/workplace-notify";
import {
  recipientIdempotencyKey,
  swapSourceKey,
} from "@/lib/notifications/idempotency";
import type { Employee, ScheduleTemplate, ShiftAssignment, ShiftDemand, ShiftSwapRequest } from "@/lib/domain/workforce";
import { internalOption } from "@/lib/workforce/coverage";
import {
  applyScheduleTemplateDrafts,
  previewApplyScheduleTemplate as previewTemplateApply,
  slotsFromWeekDemands,
} from "@/lib/workforce/schedule-templates";
import {
  applyBulkShiftEdit as applyBulkEdit,
  previewBulkShiftEdit as previewBulkEdit,
  type BulkShiftEditOp,
} from "@/lib/workforce/bulk-shift-edit";
import {
  approveShiftSwapAtomic,
  maybeExpireSwapRequest,
  rejectShiftSwap,
  respondToShiftSwap,
  validateSwapRequestCreate,
  withdrawShiftSwapRequest,
} from "@/lib/workforce/shift-swap";
import { assertWorkplaceRosterScope } from "@/lib/workforce/workplace-scope";
import {
  previewRosterPublishChanges,
  revalidateWhatChanges,
  type WhatChangesPreview,
} from "@/lib/workforce/what-changes";
import { addDaysToDate, zonedParts } from "@/lib/workforce/intervals";
import {
  employeeScheduleHref,
  employerScheduleHref,
  weekMondayParam,
} from "@/lib/workforce/workplace-hrefs";

const now = () => new Date().toISOString();

function coverageOptions(employees: Employee[], assignments: ShiftAssignment[], shift: ShiftDemand) {
  const orgAssignments = assignments.filter((a) => a.orgId === shift.orgId);
  return employees.filter((e) => e.orgId === shift.orgId).map((e) => internalOption(e, shift, orgAssignments));
}

function mapStorageUserError(err: unknown, fallback: string): never {
  if (isStorageError(err)) {
    if (err.code === "conflict") throw new UserFacingError(err.message);
    if (err.code === "forbidden") throw new UserFacingError("You do not have permission for this action.");
    if (err.code === "not_configured") throw new UserFacingError(err.message);
  }
  throw err instanceof UserFacingError ? err : new UserFacingError(fallback);
}

// ---------------------------------------------------------------- Schedule templates

export async function createScheduleTemplate(input: {
  name: string;
  description?: string;
  weekMonday: string;
  workplaceId?: string;
}): Promise<ActionResult<{ templateId: string }>> {
  return run(async () => {
    const ctx = await requireEmployer("roster:edit");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.weekMonday)) throw new UserFacingError("Invalid week.");
    const name = input.name.trim();
    if (!name) throw new UserFacingError("Template name is required.");
    const state = wf();
    const tz = ctx.org.settings.timezone || "Australia/Sydney";
    const weekEnd = addDaysToDate(input.weekMonday, 6);
    const weekDemands = (state.shiftDemands ?? []).filter((s) => {
      if (s.orgId !== ctx.org.id || s.status === "cancelled") return false;
      if (input.workplaceId && s.workplaceId !== input.workplaceId) return false;
      const day = zonedParts(s.startsAt, s.timezone || tz).date;
      return day >= input.weekMonday && day <= weekEnd;
    });
    const slots = slotsFromWeekDemands(weekDemands, input.weekMonday, tz);
    if (!slots.length) throw new UserFacingError("No shifts in this week to save as a template.");
    const at = now();
    const template: ScheduleTemplate = {
      id: newId("stm"),
      orgId: ctx.org.id,
      name,
      description: input.description?.trim() || undefined,
      slots,
      sourceWeekMonday: input.weekMonday,
      createdBy: ctx.user.id,
      createdAt: at,
      updatedAt: at,
    };
    state.scheduleTemplates ??= [];
    state.scheduleTemplates.unshift(template);
    workforceAudit(ctx.org.id, ctx.user.id, "roster.template_created", template.id, `${name} · ${slots.length} slots from ${input.weekMonday}`);
    commit();
    revalidatePath("/employer/roster");
    return { templateId: template.id };
  });
}

export async function previewApplyScheduleTemplate(input: {
  templateId: string;
  weekMonday: string;
  workplaceId?: string;
  mode?: "draft_only";
}): Promise<
  ActionResult<{
    creatable: number;
    skipped: number;
    conflicts: { slotIndex: number; reason: string; existingShiftId: string }[];
    softConflicts: { slotIndex: number; reason: string; existingShiftId: string }[];
    planned: { startsAt: string; endsAt: string; roleTitle: string; workplaceLabel: string }[];
  }>
> {
  return run(async () => {
    const ctx = await requireEmployer("roster:edit");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.weekMonday)) throw new UserFacingError("Invalid week.");
    const state = wf();
    const template = (state.scheduleTemplates ?? []).find((t) => t.id === input.templateId && t.orgId === ctx.org.id);
    if (!template) throw new UserFacingError("Template not found.");
    const preview = previewTemplateApply({
      template,
      weekMonday: input.weekMonday,
      existingDemands: state.shiftDemands ?? [],
      orgId: ctx.org.id,
      workplaceId: input.workplaceId,
      mode: input.mode ?? "draft_only",
    });
    return {
      creatable: preview.creatable,
      skipped: preview.skipped,
      conflicts: preview.conflicts.map((c) => ({
        slotIndex: c.slotIndex,
        reason: c.reason,
        existingShiftId: c.existingShiftId,
      })),
      softConflicts: preview.softConflicts.map((c) => ({
        slotIndex: c.slotIndex,
        reason: c.reason,
        existingShiftId: c.existingShiftId,
      })),
      planned: preview.planned.map((p) => ({
        startsAt: p.startsAt,
        endsAt: p.endsAt,
        roleTitle: p.roleTitle,
        workplaceLabel: p.workplaceLabel,
      })),
    };
  });
}

export async function applyScheduleTemplate(input: {
  templateId: string;
  weekMonday: string;
  workplaceId?: string;
  mode: "draft_only";
}): Promise<ActionResult<{ created: number; skipped: number }>> {
  return run(async () => {
    const ctx = await requireEmployer("roster:edit");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.weekMonday)) throw new UserFacingError("Invalid week.");
    if (input.mode !== "draft_only") throw new UserFacingError("Only draft_only apply is supported.");
    const state = wf();
    const template = (state.scheduleTemplates ?? []).find((t) => t.id === input.templateId && t.orgId === ctx.org.id);
    if (!template) throw new UserFacingError("Template not found.");
    const preview = previewTemplateApply({
      template,
      weekMonday: input.weekMonday,
      existingDemands: state.shiftDemands ?? [],
      orgId: ctx.org.id,
      workplaceId: input.workplaceId,
      mode: "draft_only",
    });
    if (preview.creatable === 0 && preview.skipped > 0) {
      throw new UserFacingError(`All ${preview.skipped} slots conflict with published shifts — nothing was created.`);
    }
    if (preview.creatable === 0) throw new UserFacingError("No draft shifts to create from this template.");
    const at = now();
    const { created, skipped } = applyScheduleTemplateDrafts({
      preview,
      orgId: ctx.org.id,
      createdBy: ctx.user.id,
      now: at,
      newId,
    });
    state.shiftDemands ??= [];
    for (const s of created) state.shiftDemands.unshift(s);
    workforceAudit(
      ctx.org.id,
      ctx.user.id,
      "roster.template_applied",
      template.id,
      `${created.length} drafts to ${input.weekMonday}; skipped ${skipped} published conflicts`,
    );
    commit();
    revalidatePath("/employer/roster");
    return { created: created.length, skipped };
  });
}

// ---------------------------------------------------------------- Bulk edit

export async function previewBulkShiftEdit(input: {
  shiftIds: string[];
  op: BulkShiftEditOp;
  /** When re-checking publish, pass the fingerprint from the earlier What changes? preview. */
  plannedFingerprint?: string;
}): Promise<
  ActionResult<{
    wouldSucceed: number;
    wouldFail: number;
    items: { shiftId: string; ok: boolean; error?: string }[];
    whatChanges?: WhatChangesPreview;
    whatChangesStillValid?: boolean;
    whatChangesDiverged?: string[];
  }>
> {
  return run(async () => {
    const ctx = await requireEmployer(input.op.kind === "publish_drafts" ? "roster:publish" : "roster:edit");
    if (!input.shiftIds.length) throw new UserFacingError("Select at least one shift.");
    const state = wf();
    const preview = previewBulkEdit({
      shifts: state.shiftDemands ?? [],
      shiftIds: input.shiftIds,
      orgId: ctx.org.id,
      op: input.op,
    });
    let whatChanges: WhatChangesPreview | undefined;
    let whatChangesStillValid: boolean | undefined;
    let whatChangesDiverged: string[] | undefined;
    if (input.op.kind === "publish_drafts") {
      const okIds = new Set(preview.items.filter((i) => i.ok).map((i) => i.shiftId));
      const draftShifts = (state.shiftDemands ?? []).filter((s) => okIds.has(s.id));
      whatChanges = previewRosterPublishChanges({
        orgId: ctx.org.id,
        draftShifts,
        assignments: state.shiftAssignments ?? [],
        employees: state.employees ?? [],
        swaps: state.shiftSwapRequests ?? [],
        extraHours: state.extraHoursRequests ?? [],
        timesheets: state.timesheets ?? [],
        payRuns: state.payRuns ?? [],
      });
      if (input.plannedFingerprint) {
        whatChangesStillValid = input.plannedFingerprint === whatChanges.plannedFingerprint;
        if (!whatChangesStillValid) {
          const check = revalidateWhatChanges(
            { plannedFingerprint: input.plannedFingerprint, items: [] },
            whatChanges,
          );
          whatChangesDiverged = check.diverged.length ? check.diverged : ["fingerprint changed"];
        } else {
          whatChangesDiverged = [];
        }
      }
    }
    return {
      wouldSucceed: preview.wouldSucceed,
      wouldFail: preview.wouldFail,
      items: preview.items.map((i) => ({ shiftId: i.shiftId, ok: i.ok, error: i.error })),
      whatChanges,
      whatChangesStillValid,
      whatChangesDiverged,
    };
  });
}

export async function applyBulkShiftEdit(input: {
  shiftIds: string[];
  op: BulkShiftEditOp;
  atomic?: boolean;
}): Promise<
  ActionResult<{
    committed: boolean;
    succeeded: number;
    failed: number;
    items: { shiftId: string; ok: boolean; error?: string }[];
  }>
> {
  return run(async () => {
    const perm = input.op.kind === "publish_drafts" ? ("roster:publish" as const) : ("roster:edit" as const);
    const ctx = await requireEmployer(perm);
    if (!input.shiftIds.length) throw new UserFacingError("Select at least one shift.");
    const state = wf();
    state.shiftDemands ??= [];
    const atomic = input.atomic === true;
    const result = applyBulkEdit({
      shifts: state.shiftDemands,
      shiftIds: input.shiftIds,
      orgId: ctx.org.id,
      op: input.op,
      atomic,
      now: now(),
    });
    if (atomic && !result.committed) {
      throw new UserFacingError(
        result.items.find((i) => i.error && !i.error.includes("Rolled back"))?.error ??
          "Bulk edit failed (atomic) — no changes were saved.",
      );
    }
    if (!result.committed && result.failed === result.items.length) {
      throw new UserFacingError(result.items[0]?.error ?? "Bulk edit failed.");
    }
    for (const item of result.items) {
      if (!item.ok) continue;
      workforceAudit(ctx.org.id, ctx.user.id, `roster.bulk_${input.op.kind}`, item.shiftId, atomic ? "atomic" : "partial");
      if (input.op.kind === "publish_drafts") queueGapAlerts(state, ctx.org.id);
      if (input.op.kind === "cancel") {
        voidRosterTimesheetsForShift(state, ctx.org.id, item.shiftId, ctx.user.id, "Shift cancelled via bulk edit — payroll hours voided");
      }
    }
    commit();
    revalidatePath("/employer/roster");
    revalidatePath("/employer/payroll/timesheets");
    revalidatePath("/candidate/employee");
    return {
      committed: result.committed,
      succeeded: result.succeeded,
      failed: result.failed,
      items: result.items.map((i) => ({ shiftId: i.shiftId, ok: i.ok, error: i.error })),
    };
  });
}

// ---------------------------------------------------------------- Shift swap / cover


/** After a staff member's ownership has been checked: server access to the org's records (live only). */
async function staffServerRepo(repo: ReturnType<typeof getWorkforceRepo>): Promise<ReturnType<typeof getWorkforceRepo>> {
  if (dataMode() === "demo") return repo;
  const { createSupabaseWorkforceRepo } = await import("@/server/db/supabase-workforce-repo");
  return createSupabaseWorkforceRepo({ useServiceRole: true });
}

export async function requestShiftSwap(input: {
  assignmentId: string;
  toEmployeeId?: string;
  note?: string;
  /** Stable client id for exactly-once retries. */
  clientRequestId?: string;
}): Promise<ActionResult<{ swapId: string }>> {
  return run(async () => {
    const session = await getSessionUser();
    if (!session) throw new UserFacingError("Sign in required.");
    let repo = getWorkforceRepo();

    // Resolve assignment via org-scoped employee list (works demo + supabase).
    const mine = await listEmploymentsForUser(session.user.id, { candidateId: session.user.candidateId });
    let assignment: ShiftAssignment | null = null;
    let employee: Employee | null = null;
    for (const emp of mine) {
      const found = await repo.getShiftAssignment(emp.orgId, input.assignmentId);
      if (found && found.employeeId === emp.id) {
        assignment = found;
        employee = emp;
        break;
      }
    }
    if (!assignment || !employee) throw new UserFacingError("This assignment is not yours.");
    if (employee.status !== "active" && employee.status !== "onboarding" && employee.status !== "pending") {
      throw new UserFacingError("Employment is not active for swap requests.");
    }
    // The assignment is theirs (checked above). Choosing a teammate needs to see the team, which staff can't read with their own access.
    repo = await staffServerRepo(repo);
    const shift = await repo.getShiftDemand(assignment.orgId, assignment.shiftId);
    if (!shift) throw new UserFacingError("Shift not found.");

    const clientId = input.clientRequestId?.trim();
    if (clientId) {
      const existingById = await repo.getShiftSwapRequest(assignment.orgId, clientId);
      if (existingById && existingById.fromEmployeeId === employee.id) {
        return { swapId: existingById.id };
      }
    }

    const [employees, assignments, existingOpen] = await Promise.all([
      repo.listEmployees(assignment.orgId),
      repo.listShiftAssignments(assignment.orgId, { shiftId: shift.id }),
      repo.listShiftSwapRequests(assignment.orgId, {
        assignmentId: assignment.id,
        status: ["requested", "accepted"],
      }),
    ]);
    const toOption = input.toEmployeeId
      ? coverageOptions(employees, assignments, shift).find((o) => o.employeeId === input.toEmployeeId)
      : undefined;
    const err = validateSwapRequestCreate({
      assignment,
      shift,
      fromEmployeeId: employee.id,
      toEmployeeId: input.toEmployeeId,
      toOption,
      existingOpen,
    });
    if (err) throw new UserFacingError(err);

    const at = now();
    const expiresAt = new Date(new Date(shift.startsAt).getTime() - 60_000).toISOString();
    const req: ShiftSwapRequest = {
      id: clientId || newId("swp"),
      orgId: assignment.orgId,
      assignmentId: assignment.id,
      shiftId: assignment.shiftId,
      fromEmployeeId: employee.id,
      toEmployeeId: input.toEmployeeId,
      note: input.note?.trim() || undefined,
      status: "requested",
      fromAssignmentVersion: assignment.version,
      expiresAt,
      version: 1,
      createdAt: at,
      updatedAt: at,
    };
    const saved = await repo.insertShiftSwapRequest(req);
    const sourceKey = swapSourceKey(saved.id);
    await recordWorkplaceAudit({
      orgId: assignment.orgId,
      actorId: session.user.id,
      action: "roster.swap_requested",
      targetType: "workforce",
      targetId: saved.id,
      detail: `${employee.fullName} → ${input.toEmployeeId ?? "open cover"}`,
      idempotencyKey: `audit:roster.swap_requested:${saved.id}`,
    });
    const week = weekMondayParam(shift.startsAt, shift.timezone);
    await emitWorkplaceOrgNotify({
      orgId: assignment.orgId,
      exceptUserId: session.user.id,
      entry: {
        kind: "roster",
        section: "workplace",
        title: `${employee.fullName} requested a shift ${input.toEmployeeId ? "swap" : "cover"}`,
        body: `${shift.roleTitle} · ${shift.workplaceLabel} — review on Schedule (chat cannot approve).`,
        href: employerScheduleHref({
          shiftId: shift.id,
          assignmentId: assignment.id,
          week,
          view: "swap",
          highlight: saved.id,
        }),
        actionRequired: true,
        sourceKey,
        idempotencyKey: `swap.requested:${saved.id}:mgr`,
      },
    });
    if (input.toEmployeeId) {
      const toEmp = employees.find((e) => e.id === input.toEmployeeId);
      if (toEmp) {
        await emitEmployeeNotification(toEmp, {
          kind: "shift",
          title: `Cover request: ${shift.roleTitle}`,
          body: `${employee.fullName} asked you to cover · accept or decline in My Job (not in chat).`,
          href: employeeScheduleHref({
            employment: toEmp.id,
            shiftId: shift.id,
            assignmentId: assignment.id,
            highlight: saved.id,
          }),
          section: "my_job",
          sourceKey,
          idempotencyKey: recipientIdempotencyKey(`swap.requested:${saved.id}:cover`, toEmp.userId ?? toEmp.id),
        });
      }
    }
    revalidatePath("/candidate/employee");
    revalidatePath("/employer/roster");
    revalidatePath("/employer/requests");
    return { swapId: saved.id };
  });
}

export async function respondShiftSwap(swapId: string, response: "accept" | "decline"): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const session = await getSessionUser();
    if (!session) throw new UserFacingError("Sign in required.");
    let repo = getWorkforceRepo();
    const mine = await listEmploymentsForUser(session.user.id, { candidateId: session.user.candidateId });
    let req: ShiftSwapRequest | null = null;
    let employee: Employee | null = null;
    for (const emp of mine) {
      const found = await repo.getShiftSwapRequest(emp.orgId, swapId);
      if (found && found.toEmployeeId === emp.id) {
        req = found;
        employee = emp;
        break;
      }
    }
    if (!req || !employee) throw new UserFacingError("This swap was not offered to you.");
    repo = await staffServerRepo(repo);
    if (!req.toEmployeeId) throw new UserFacingError("This is an open cover request — a manager decides.");

    const shift = await repo.getShiftDemand(req.orgId, req.shiftId);
    const at = now();
    const working = { ...req };
    if (maybeExpireSwapRequest(working, shift ?? undefined, at)) {
      await repo.upsertShiftSwapRequest(working, { expectedVersion: req.version });
      throw new UserFacingError("This swap request has expired.");
    }
    const result = respondToShiftSwap({ req: working, responderEmployeeId: employee.id, response, now: at });
    if (!result.ok) throw new UserFacingError(result.error);
    try {
      await repo.upsertShiftSwapRequest(working, { expectedVersion: req.version });
    } catch (err) {
      mapStorageUserError(err, "Could not save swap response.");
    }

    const fromEmp = await repo.getEmployee(req.orgId, req.fromEmployeeId);
    const sourceKey = swapSourceKey(req.id);
    await recordWorkplaceAudit({
      orgId: req.orgId,
      actorId: session.user.id,
      action: response === "accept" ? "roster.swap_accepted" : "roster.swap_declined",
      targetType: "workforce",
      targetId: req.id,
      detail: employee.fullName,
      idempotencyKey: `audit:roster.swap_${response}:${req.id}:${req.version}`,
    });
    if (fromEmp) {
      await emitEmployeeNotification(fromEmp, {
        kind: "shift",
        title: response === "accept" ? "Cover accepted — awaiting manager approval" : "Cover declined",
        body: `${employee.fullName} ${response === "accept" ? "accepted" : "declined"} your swap request.`,
        href: employeeScheduleHref({ employment: fromEmp.id, shiftId: req.shiftId, highlight: req.id }),
        section: "my_job",
        sourceKey,
        idempotencyKey: `swap.responded:${req.id}:${response}:from`,
      });
    }
    await emitWorkplaceOrgNotify({
      orgId: req.orgId,
      exceptUserId: session.user.id,
      entry: {
        kind: "roster",
        section: "workplace",
        title: response === "accept" ? "Swap accepted — approval needed" : "Swap declined by cover person",
        body: `${employee.fullName} · open Schedule to decide (chat cannot approve).`,
        href: employerScheduleHref({
          shiftId: req.shiftId,
          assignmentId: req.assignmentId,
          week: weekMondayParam(shift?.startsAt ?? at, shift?.timezone),
          view: "swap",
          highlight: req.id,
        }),
        actionRequired: response === "accept",
        sourceKey,
        idempotencyKey: `swap.responded:${req.id}:${response}:mgr`,
      },
    });
    if (response === "decline") {
      await clearWorkplaceNotificationSource(sourceKey);
    }
    revalidatePath("/candidate/employee");
    revalidatePath("/employer/roster");
    revalidatePath("/employer/requests");
  });
}

export async function decideShiftSwap(swapId: string, decision: "approve" | "reject"): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const ctx = await requireEmployer("roster:edit");
    const repo = getWorkforceRepo();
    const req = await repo.getShiftSwapRequest(ctx.org.id, swapId);
    if (!req) throw new UserFacingError("Swap request not found.");
    const shift = await repo.getShiftDemand(ctx.org.id, req.shiftId);
    const assignment = await repo.getShiftAssignment(ctx.org.id, req.assignmentId);
    if (shift) {
      const scopeErr = assertWorkplaceRosterScope(ctx.access.locations, {
        id: shift.workplaceId,
        label: shift.workplaceLabel,
      });
      if (scopeErr) throw new UserFacingError(scopeErr);
    }

    const at = now();
    const working = { ...req };

    if (maybeExpireSwapRequest(working, shift ?? undefined, at)) {
      await repo.upsertShiftSwapRequest(working, { expectedVersion: req.version });
      throw new UserFacingError("This swap request has expired.");
    }

    if (decision === "reject") {
      // Idempotent reject retry.
      if (working.status === "rejected") return;
      const rejected = rejectShiftSwap({ req: working, actorId: ctx.user.id, now: at });
      if (!rejected.ok) throw new UserFacingError(rejected.error);
      try {
        await repo.upsertShiftSwapRequest(working, { expectedVersion: req.version });
      } catch (err) {
        mapStorageUserError(err, "Could not reject swap.");
      }
      await recordWorkplaceAudit({
        orgId: ctx.org.id,
        actorId: ctx.user.id,
        action: "roster.swap_rejected",
        targetType: "workforce",
        targetId: req.id,
        detail: "",
        idempotencyKey: `audit:roster.swap_rejected:${req.id}`,
      });
      await clearWorkplaceNotificationSource(swapSourceKey(req.id));
      revalidatePath("/employer/roster");
      revalidatePath("/employer/requests");
      revalidatePath("/candidate/employee");
      return;
    }

    // Idempotent approve retry (source record already resolved).
    if (working.status === "approved") return;

    if (!assignment || !shift) throw new UserFacingError("Assignment or shift not found.");
    const [employees, assignments] = await Promise.all([
      repo.listEmployees(ctx.org.id),
      repo.listShiftAssignments(ctx.org.id, { shiftId: shift.id }),
    ]);
    const toOption = req.toEmployeeId
      ? coverageOptions(employees, assignments, shift).find((o) => o.employeeId === req.toEmployeeId)
      : undefined;

    const asnWorking = { ...assignment };
    const assignmentsWorking = assignments.map((a) => (a.id === asnWorking.id ? asnWorking : { ...a }));
    const expectedSwapVersion = req.version;
    const expectedAssignmentVersion = assignment.version;
    const approved = approveShiftSwapAtomic({
      req: working,
      assignment: asnWorking,
      shift,
      toOption,
      assignments: assignmentsWorking,
      now: at,
      actorId: ctx.user.id,
      newId,
    });
    if (!approved.ok) throw new UserFacingError(approved.error);

    try {
      await repo.commitShiftSwapApproval({
        swap: working,
        withdrawnAssignment: asnWorking,
        newAssignment: approved.newAssignment,
        expectedSwapVersion,
        expectedAssignmentVersion,
        actorId: ctx.user.id,
      });
    } catch (err) {
      mapStorageUserError(err, "Could not approve swap.");
    }

    if (dataMode() === "demo" && approved.newAssignment?.status === "confirmed") {
      const state = wf();
      syncTimesheetFromConfirmedAssignment(state, approved.newAssignment, shift, ctx.user.id);
      queueGapAlerts(state, ctx.org.id);
      commit();
    }

    const sourceKey = swapSourceKey(req.id);
    await recordWorkplaceAudit({
      orgId: ctx.org.id,
      actorId: ctx.user.id,
      action: "roster.swap_approved",
      targetType: "workforce",
      targetId: req.id,
      detail: approved.newAssignment
        ? `reassigned → ${approved.newAssignment.employeeId}`
        : "open cover — assignment withdrawn",
      idempotencyKey: `audit:roster.swap_approved:${req.id}`,
    });
    const fromEmp = employees.find((e) => e.id === req.fromEmployeeId);
    const toEmp = req.toEmployeeId ? employees.find((e) => e.id === req.toEmployeeId) : undefined;
    if (fromEmp) {
      await emitEmployeeNotification(fromEmp, {
        kind: "shift",
        title: "Swap approved — you are off this shift",
        body: shift.roleTitle,
        href: employeeScheduleHref({ employment: fromEmp.id, shiftId: shift.id, highlight: req.id }),
        section: "my_job",
        sourceKey,
        idempotencyKey: `swap.approved:${req.id}:from`,
      });
    }
    if (toEmp && approved.newAssignment) {
      await emitEmployeeNotification(toEmp, {
        kind: "shift",
        title:
          approved.newAssignment.status === "confirmed"
            ? "Cover confirmed on your roster"
            : "Cover assigned — waiting for confirmation path",
        body: `${shift.roleTitle} · ${shift.workplaceLabel}`,
        href: employeeScheduleHref({
          employment: toEmp.id,
          shiftId: shift.id,
          assignmentId: approved.newAssignment.id,
          highlight: req.id,
        }),
        section: "my_job",
        sourceKey,
        idempotencyKey: `swap.approved:${req.id}:to`,
      });
    }
    await clearWorkplaceNotificationSource(sourceKey);
    revalidatePath("/employer/roster");
    revalidatePath("/employer/payroll/timesheets");
    revalidatePath("/employer/requests");
    revalidatePath("/candidate/employee");
  });
}

export async function withdrawShiftSwap(swapId: string): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const session = await getSessionUser();
    if (!session) throw new UserFacingError("Sign in required.");
    let repo = getWorkforceRepo();
    const mine = await listEmploymentsForUser(session.user.id, { candidateId: session.user.candidateId });
    let req: ShiftSwapRequest | null = null;
    let employee: Employee | null = null;
    for (const emp of mine) {
      const found = await repo.getShiftSwapRequest(emp.orgId, swapId);
      if (found && found.fromEmployeeId === emp.id) {
        req = found;
        employee = emp;
        break;
      }
    }
    if (!req || !employee) throw new UserFacingError("Only the requester can withdraw this swap.");
    repo = await staffServerRepo(repo);
    const working = { ...req };
    const result = withdrawShiftSwapRequest({ req: working, actorEmployeeId: employee.id, now: now() });
    if (!result.ok) throw new UserFacingError(result.error);
    try {
      await repo.upsertShiftSwapRequest(working, { expectedVersion: req.version });
    } catch (err) {
      mapStorageUserError(err, "Could not withdraw swap.");
    }
    await recordWorkplaceAudit({
      orgId: req.orgId,
      actorId: session.user.id,
      action: "roster.swap_withdrawn",
      targetType: "workforce",
      targetId: req.id,
      detail: "",
      idempotencyKey: `audit:roster.swap_withdrawn:${req.id}`,
    });
    await clearWorkplaceNotificationSource(swapSourceKey(req.id));
    revalidatePath("/candidate/employee");
    revalidatePath("/employer/roster");
    revalidatePath("/employer/requests");
  });
}

export async function expireShiftSwap(swapId: string): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const ctx = await requireEmployer("roster:edit");
    const repo = getWorkforceRepo();
    const req = await repo.getShiftSwapRequest(ctx.org.id, swapId);
    if (!req) throw new UserFacingError("Swap request not found.");
    const shift = await repo.getShiftDemand(ctx.org.id, req.shiftId);
    if (shift) {
      const scopeErr = assertWorkplaceRosterScope(ctx.access.locations, {
        id: shift.workplaceId,
        label: shift.workplaceLabel,
      });
      if (scopeErr) throw new UserFacingError(scopeErr);
    }
    const at = now();
    const working = { ...req };
    if (!maybeExpireSwapRequest(working, shift ?? undefined, at)) {
      if (req.status !== "requested" && req.status !== "accepted") {
        throw new UserFacingError("Only an open swap can be expired.");
      }
      working.status = "expired";
      working.updatedAt = at;
      working.version++;
    }
    try {
      await repo.upsertShiftSwapRequest(working, { expectedVersion: req.version });
    } catch (err) {
      mapStorageUserError(err, "Could not expire swap.");
    }
    await recordWorkplaceAudit({
      orgId: ctx.org.id,
      actorId: ctx.user.id,
      action: "roster.swap_expired",
      targetType: "workforce",
      targetId: req.id,
      detail: "",
      idempotencyKey: `audit:roster.swap_expired:${req.id}`,
    });
    await clearWorkplaceNotificationSource(swapSourceKey(req.id));
    revalidatePath("/employer/roster");
    revalidatePath("/employer/requests");
    revalidatePath("/candidate/employee");
  });
}
