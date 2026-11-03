"use server";

import { revalidatePath } from "next/cache";
import { getSessionUser, requireEmployer } from "@/server/auth/session";
import { commit } from "@/server/demo/store";
import { newId } from "@/server/util/ids";
import { run, UserFacingError, type ActionResult } from "./result";
import {
  internalOptions,
  queueGapAlerts,
  syncTimesheetFromConfirmedAssignment,
  voidRosterTimesheetsForShift,
  wf,
  workforceAudit,
} from "@/server/services/workforce";
import { notify, notifyOrgMembers } from "@/server/services/audit";
import type { Employee, ScheduleTemplate, ShiftSwapRequest } from "@/lib/domain/workforce";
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
import { addDaysToDate, zonedParts } from "@/lib/workforce/intervals";
import {
  employeeScheduleHref,
  employerScheduleHref,
  weekMondayParam,
} from "@/lib/workforce/workplace-hrefs";

const now = () => new Date().toISOString();

function notifyEmployee(employee: Employee, entry: Omit<Parameters<typeof notify>[0], "userId">) {
  const state = wf();
  const userId =
    employee.userId ??
    (employee.candidateId ? state.candidates.find((c) => c.id === employee.candidateId)?.userId : undefined);
  if (!userId) return;
  notify({ ...entry, userId, section: entry.section ?? "my_job" });
}

function findOwnedEmployment(sessionUserId: string, candidateId: string | undefined, employeeId: string) {
  const state = wf();
  const employee = (state.employees ?? []).find((e) => e.id === employeeId);
  if (!employee) return null;
  if (employee.userId === sessionUserId) return employee;
  if (candidateId && employee.candidateId === candidateId) return employee;
  return null;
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
}): Promise<
  ActionResult<{
    wouldSucceed: number;
    wouldFail: number;
    items: { shiftId: string; ok: boolean; error?: string }[];
  }>
> {
  return run(async () => {
    const ctx = await requireEmployer("roster:edit");
    if (!input.shiftIds.length) throw new UserFacingError("Select at least one shift.");
    const preview = previewBulkEdit({
      shifts: wf().shiftDemands ?? [],
      shiftIds: input.shiftIds,
      orgId: ctx.org.id,
      op: input.op,
    });
    return {
      wouldSucceed: preview.wouldSucceed,
      wouldFail: preview.wouldFail,
      items: preview.items.map((i) => ({ shiftId: i.shiftId, ok: i.ok, error: i.error })),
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

export async function requestShiftSwap(input: {
  assignmentId: string;
  toEmployeeId?: string;
  note?: string;
}): Promise<ActionResult<{ swapId: string }>> {
  return run(async () => {
    const session = await getSessionUser();
    if (!session) throw new UserFacingError("Sign in required.");
    const state = wf();
    state.shiftSwapRequests ??= [];
    const assignment = (state.shiftAssignments ?? []).find((a) => a.id === input.assignmentId);
    if (!assignment) throw new UserFacingError("Assignment not found.");
    const employee = findOwnedEmployment(session.user.id, session.user.candidateId, assignment.employeeId);
    if (!employee) throw new UserFacingError("This assignment is not yours.");
    if (employee.status !== "active" && employee.status !== "onboarding" && employee.status !== "pending") {
      throw new UserFacingError("Employment is not active for swap requests.");
    }
    const shift = (state.shiftDemands ?? []).find((s) => s.id === assignment.shiftId);
    if (!shift) throw new UserFacingError("Shift not found.");
    const toOption = input.toEmployeeId
      ? internalOptions(state, shift).find((o) => o.employeeId === input.toEmployeeId)
      : undefined;
    const err = validateSwapRequestCreate({
      assignment,
      shift,
      fromEmployeeId: employee.id,
      toEmployeeId: input.toEmployeeId,
      toOption,
      existingOpen: state.shiftSwapRequests.filter((r) => r.orgId === assignment.orgId),
    });
    if (err) throw new UserFacingError(err);

    const at = now();
    const expiresAt = new Date(new Date(shift.startsAt).getTime() - 60_000).toISOString();
    const req: ShiftSwapRequest = {
      id: newId("swp"),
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
    state.shiftSwapRequests.unshift(req);
    workforceAudit(assignment.orgId, session.user.id, "roster.swap_requested", req.id, `${employee.fullName} → ${input.toEmployeeId ?? "open cover"}`);

    const week = weekMondayParam(shift.startsAt, shift.timezone);
    notifyOrgMembers(
      assignment.orgId,
      {
        kind: "roster",
        section: "workplace",
        title: `${employee.fullName} requested a shift ${input.toEmployeeId ? "swap" : "cover"}`,
        body: `${shift.roleTitle} · ${shift.workplaceLabel} — review on Schedule (chat cannot approve).`,
        href: employerScheduleHref({ shiftId: shift.id, assignmentId: assignment.id, week, view: "swap", highlight: req.id }),
        actionRequired: true,
      },
      { exceptUserId: session.user.id },
    );
    if (input.toEmployeeId) {
      const toEmp = (state.employees ?? []).find((e) => e.id === input.toEmployeeId);
      if (toEmp) {
        notifyEmployee(toEmp, {
          kind: "shift",
          title: `Cover request: ${shift.roleTitle}`,
          body: `${employee.fullName} asked you to cover · accept or decline in My Job (not in chat).`,
          href: employeeScheduleHref({ employment: toEmp.id, shiftId: shift.id, assignmentId: assignment.id, highlight: req.id }),
          section: "my_job",
        });
      }
    }
    commit();
    revalidatePath("/candidate/employee");
    revalidatePath("/employer/roster");
    return { swapId: req.id };
  });
}

export async function respondShiftSwap(swapId: string, response: "accept" | "decline"): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const session = await getSessionUser();
    if (!session) throw new UserFacingError("Sign in required.");
    const state = wf();
    state.shiftSwapRequests ??= [];
    const req = state.shiftSwapRequests.find((r) => r.id === swapId);
    if (!req) throw new UserFacingError("Swap request not found.");
    if (!req.toEmployeeId) throw new UserFacingError("This is an open cover request — a manager decides.");
    const employee = findOwnedEmployment(session.user.id, session.user.candidateId, req.toEmployeeId);
    if (!employee) throw new UserFacingError("This swap was not offered to you.");
    const shift = (state.shiftDemands ?? []).find((s) => s.id === req.shiftId);
    const at = now();
    if (maybeExpireSwapRequest(req, shift, at)) {
      commit();
      throw new UserFacingError("This swap request has expired.");
    }
    const result = respondToShiftSwap({ req, responderEmployeeId: employee.id, response, now: at });
    if (!result.ok) throw new UserFacingError(result.error);
    workforceAudit(req.orgId, session.user.id, response === "accept" ? "roster.swap_accepted" : "roster.swap_declined", req.id, employee.fullName);
    const fromEmp = (state.employees ?? []).find((e) => e.id === req.fromEmployeeId);
    if (fromEmp) {
      notifyEmployee(fromEmp, {
        kind: "shift",
        title: response === "accept" ? "Cover accepted — awaiting manager approval" : "Cover declined",
        body: `${employee.fullName} ${response === "accept" ? "accepted" : "declined"} your swap request.`,
        href: employeeScheduleHref({ employment: fromEmp.id, shiftId: req.shiftId, highlight: req.id }),
        section: "my_job",
      });
    }
    notifyOrgMembers(
      req.orgId,
      {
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
      },
      { exceptUserId: session.user.id },
    );
    commit();
    revalidatePath("/candidate/employee");
    revalidatePath("/employer/roster");
  });
}

export async function decideShiftSwap(swapId: string, decision: "approve" | "reject"): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const ctx = await requireEmployer("roster:edit");
    const state = wf();
    state.shiftSwapRequests ??= [];
    state.shiftAssignments ??= [];
    const req = state.shiftSwapRequests.find((r) => r.id === swapId && r.orgId === ctx.org.id);
    if (!req) throw new UserFacingError("Swap request not found.");
    const shift = (state.shiftDemands ?? []).find((s) => s.id === req.shiftId && s.orgId === ctx.org.id);
    const assignment = state.shiftAssignments.find((a) => a.id === req.assignmentId && a.orgId === ctx.org.id);
    const at = now();
    if (maybeExpireSwapRequest(req, shift, at)) {
      commit();
      throw new UserFacingError("This swap request has expired.");
    }

    if (decision === "reject") {
      const rejected = rejectShiftSwap({ req, actorId: ctx.user.id, now: at });
      if (!rejected.ok) throw new UserFacingError(rejected.error);
      workforceAudit(ctx.org.id, ctx.user.id, "roster.swap_rejected", req.id, "");
      for (const empId of [req.fromEmployeeId, req.toEmployeeId].filter(Boolean) as string[]) {
        const emp = (state.employees ?? []).find((e) => e.id === empId);
        if (emp) {
          notifyEmployee(emp, {
            kind: "shift",
            title: "Swap request rejected",
            body: shift ? `${shift.roleTitle} · ${shift.workplaceLabel}` : "Your manager rejected the swap.",
            href: employeeScheduleHref({ employment: emp.id, shiftId: req.shiftId, highlight: req.id }),
            section: "my_job",
          });
        }
      }
      commit();
      revalidatePath("/employer/roster");
      revalidatePath("/candidate/employee");
      return;
    }

    if (!assignment || !shift) throw new UserFacingError("Assignment or shift not found.");
    const toOption = req.toEmployeeId
      ? internalOptions(state, shift).find((o) => o.employeeId === req.toEmployeeId)
      : undefined;
    const approved = approveShiftSwapAtomic({
      req,
      assignment,
      shift,
      toOption,
      assignments: state.shiftAssignments,
      now: at,
      actorId: ctx.user.id,
      newId,
    });
    if (!approved.ok) throw new UserFacingError(approved.error);

    if (approved.newAssignment?.status === "confirmed") {
      syncTimesheetFromConfirmedAssignment(state, approved.newAssignment, shift, ctx.user.id);
    }
    queueGapAlerts(state, ctx.org.id);
    workforceAudit(
      ctx.org.id,
      ctx.user.id,
      "roster.swap_approved",
      req.id,
      approved.newAssignment
        ? `reassigned → ${approved.newAssignment.employeeId}`
        : "open cover — assignment withdrawn",
    );

    const fromEmp = (state.employees ?? []).find((e) => e.id === req.fromEmployeeId);
    const toEmp = req.toEmployeeId ? (state.employees ?? []).find((e) => e.id === req.toEmployeeId) : undefined;
    if (fromEmp) {
      notifyEmployee(fromEmp, {
        kind: "shift",
        title: "Swap approved — you are off this shift",
        body: shift.roleTitle,
        href: employeeScheduleHref({ employment: fromEmp.id, shiftId: shift.id, highlight: req.id }),
        section: "my_job",
      });
    }
    if (toEmp && approved.newAssignment) {
      notifyEmployee(toEmp, {
        kind: "shift",
        title: approved.newAssignment.status === "confirmed" ? "Cover confirmed on your roster" : "Cover assigned — waiting for confirmation path",
        body: `${shift.roleTitle} · ${shift.workplaceLabel}`,
        href: employeeScheduleHref({
          employment: toEmp.id,
          shiftId: shift.id,
          assignmentId: approved.newAssignment.id,
          highlight: req.id,
        }),
        section: "my_job",
      });
    }
    commit();
    revalidatePath("/employer/roster");
    revalidatePath("/employer/payroll/timesheets");
    revalidatePath("/candidate/employee");
  });
}

export async function withdrawShiftSwap(swapId: string): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const session = await getSessionUser();
    if (!session) throw new UserFacingError("Sign in required.");
    const state = wf();
    state.shiftSwapRequests ??= [];
    const req = state.shiftSwapRequests.find((r) => r.id === swapId);
    if (!req) throw new UserFacingError("Swap request not found.");
    const employee = findOwnedEmployment(session.user.id, session.user.candidateId, req.fromEmployeeId);
    if (!employee) throw new UserFacingError("Only the requester can withdraw this swap.");
    const result = withdrawShiftSwapRequest({ req, actorEmployeeId: employee.id, now: now() });
    if (!result.ok) throw new UserFacingError(result.error);
    workforceAudit(req.orgId, session.user.id, "roster.swap_withdrawn", req.id, "");
    commit();
    revalidatePath("/candidate/employee");
    revalidatePath("/employer/roster");
  });
}

export async function expireShiftSwap(swapId: string): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const ctx = await requireEmployer("roster:edit");
    const state = wf();
    state.shiftSwapRequests ??= [];
    const req = state.shiftSwapRequests.find((r) => r.id === swapId && r.orgId === ctx.org.id);
    if (!req) throw new UserFacingError("Swap request not found.");
    const shift = (state.shiftDemands ?? []).find((s) => s.id === req.shiftId);
    const at = now();
    if (!maybeExpireSwapRequest(req, shift, at)) {
      // Force-expire open requests.
      if (req.status !== "requested" && req.status !== "accepted") {
        throw new UserFacingError("Only an open swap can be expired.");
      }
      req.status = "expired";
      req.updatedAt = at;
      req.version++;
    }
    workforceAudit(ctx.org.id, ctx.user.id, "roster.swap_expired", req.id, "");
    commit();
    revalidatePath("/employer/roster");
    revalidatePath("/candidate/employee");
  });
}
