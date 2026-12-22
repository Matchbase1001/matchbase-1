"use server";

import { revalidatePath } from "next/cache";
import type { Employee, ShiftAssignment, ShiftDemand } from "@/lib/domain/workforce";
import { fatalPlacementReason, internalOption } from "@/lib/workforce/coverage";
import { zonedParts } from "@/lib/workforce/intervals";
import { placementConflict, retimedInterval } from "@/lib/workforce/schedule-placement";
import { requireEmployer } from "@/server/auth/session";
import { commit } from "@/server/demo/store";
import { wf, workforceAudit } from "@/server/services/workforce";
import { run as runAction, UserFacingError, type ActionResult } from "./result";
import { withLivePayrollSession } from "@/server/payroll/live-workspace";

async function run<T>(fn: () => Promise<T> | T): Promise<ActionResult<T>> {
  return runAction(() => withLivePayrollSession(fn));
}

const now = () => new Date().toISOString();

function liveAssignments(orgId: string) {
  return (wf().shiftAssignments ?? []).filter(
    (a) => a.orgId === orgId && a.status !== "declined" && a.status !== "withdrawn",
  );
}

function shiftDelta(shift: ShiftDemand, assignment: ShiftAssignment, next: { startsAt: string; endsAt: string }, orgId: string) {
  const others = liveAssignments(orgId).filter((a) => a.shiftId === shift.id && a.id !== assignment.id);
  if (others.length) return;
  const delta = new Date(next.startsAt).getTime() - new Date(assignment.startsAt).getTime();
  shift.startsAt = new Date(new Date(shift.startsAt).getTime() + delta).toISOString();
  shift.endsAt = new Date(new Date(shift.endsAt).getTime() + delta).toISOString();
  shift.breaks = (shift.breaks ?? []).map((b) => ({
    ...b,
    startsAt: new Date(new Date(b.startsAt).getTime() + delta).toISOString(),
    endsAt: new Date(new Date(b.endsAt).getTime() + delta).toISOString(),
  }));
  shift.revision++;
  shift.updatedAt = now();
}

function assertDraftPlacement(input: {
  shift: ShiftDemand;
  employee: Employee;
  startsAt: string;
  endsAt: string;
  timeZone: string;
  assignments: ShiftAssignment[];
  ignoreShiftIds: string[];
}) {
  if (input.shift.status === "cancelled") throw new UserFacingError("Cancelled shifts can't be moved.");
  if (new Date(input.endsAt) <= new Date(input.startsAt)) throw new UserFacingError("Shift end must be after start.");
  const conflict = placementConflict({
    employeeName: input.employee.fullName,
    availability: input.employee.availability,
    startsAt: input.startsAt,
    endsAt: input.endsAt,
    timeZone: input.timeZone,
    others: input.assignments.filter(
      (a) => a.employeeId === input.employee.id && !input.ignoreShiftIds.includes(a.shiftId) && a.status !== "declined" && a.status !== "withdrawn",
    ),
  });
  if (conflict) throw new UserFacingError(conflict);
  const probe: ShiftDemand = { ...input.shift, startsAt: input.startsAt, endsAt: input.endsAt };
  const option = internalOption(input.employee, probe, input.assignments);
  const blocked = fatalPlacementReason(option);
  if (blocked) throw new UserFacingError(`${input.employee.fullName.split(/\s+/)[0] || input.employee.fullName}: ${blocked}`);
}

/** Move one draft assignment onto another person and/or date. Stays unpublished and does not notify. */
export async function moveDraftShift(input: {
  assignmentId: string;
  toEmployeeId: string;
  toDate: string;
}): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const ctx = await requireEmployer("roster:edit");
    const state = wf();
    const assignment = (state.shiftAssignments ?? []).find((a) => a.id === input.assignmentId && a.orgId === ctx.org.id);
    if (!assignment || assignment.status === "declined" || assignment.status === "withdrawn") {
      throw new UserFacingError("That shift is no longer on the schedule.");
    }
    const shift = (state.shiftDemands ?? []).find((s) => s.id === assignment.shiftId && s.orgId === ctx.org.id);
    if (!shift) throw new UserFacingError("Shift not found.");
    const employee = (state.employees ?? []).find((e) => e.id === input.toEmployeeId && e.orgId === ctx.org.id);
    if (!employee) throw new UserFacingError("Employee not found in this organisation.");
    const tz = shift.timezone || ctx.org.settings.timezone || "Australia/Sydney";
    const currentDay = zonedParts(assignment.startsAt, tz).date;
    if (assignment.employeeId === employee.id && currentDay === input.toDate) return;

    const next = retimedInterval(assignment.startsAt, assignment.endsAt, input.toDate, tz);
    const proposed = (state.shiftAssignments ?? []).map((a) =>
      a.id === assignment.id ? { ...a, employeeId: employee.id, startsAt: next.startsAt, endsAt: next.endsAt } : a,
    );
    assertDraftPlacement({
      shift,
      employee,
      startsAt: next.startsAt,
      endsAt: next.endsAt,
      timeZone: tz,
      assignments: proposed,
      ignoreShiftIds: [shift.id],
    });

    shiftDelta(shift, assignment, next, ctx.org.id);
    assignment.employeeId = employee.id;
    assignment.startsAt = next.startsAt;
    assignment.endsAt = next.endsAt;
    assignment.version++;
    assignment.updatedAt = now();
    workforceAudit(ctx.org.id, ctx.user.id, "roster.draft_moved", shift.id, `${employee.fullName} ${next.startsAt}`);
    commit();
    revalidatePath("/employer/roster");
  });
}

/** Swap the employee and date of two draft shifts in one save. Each shift keeps its own hours. */
export async function swapDraftShifts(input: { assignmentId: string; ontoAssignmentId: string }): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const ctx = await requireEmployer("roster:edit");
    const state = wf();
    if (input.assignmentId === input.ontoAssignmentId) return;
    const a = (state.shiftAssignments ?? []).find((x) => x.id === input.assignmentId && x.orgId === ctx.org.id);
    const b = (state.shiftAssignments ?? []).find((x) => x.id === input.ontoAssignmentId && x.orgId === ctx.org.id);
    if (!a || !b || a.status === "declined" || a.status === "withdrawn" || b.status === "declined" || b.status === "withdrawn") {
      throw new UserFacingError("Those shifts are no longer on the schedule.");
    }
    const shiftA = (state.shiftDemands ?? []).find((s) => s.id === a.shiftId && s.orgId === ctx.org.id);
    const shiftB = (state.shiftDemands ?? []).find((s) => s.id === b.shiftId && s.orgId === ctx.org.id);
    if (!shiftA || !shiftB) throw new UserFacingError("Shift not found.");
    if (shiftA.status === "cancelled" || shiftB.status === "cancelled") throw new UserFacingError("Cancelled shifts can't be swapped.");
    const empA = (state.employees ?? []).find((e) => e.id === a.employeeId && e.orgId === ctx.org.id);
    const empB = (state.employees ?? []).find((e) => e.id === b.employeeId && e.orgId === ctx.org.id);
    if (!empA || !empB) throw new UserFacingError("Employee not found in this organisation.");
    const tzA = shiftA.timezone || ctx.org.settings.timezone || "Australia/Sydney";
    const tzB = shiftB.timezone || ctx.org.settings.timezone || "Australia/Sydney";
    const dayA = zonedParts(a.startsAt, tzA).date;
    const dayB = zonedParts(b.startsAt, tzB).date;
    const aNext = retimedInterval(a.startsAt, a.endsAt, dayB, tzA);
    const bNext = retimedInterval(b.startsAt, b.endsAt, dayA, tzB);
    const proposed = (state.shiftAssignments ?? []).map((row) => {
      if (row.id === a.id) return { ...row, employeeId: empB.id, startsAt: aNext.startsAt, endsAt: aNext.endsAt };
      if (row.id === b.id) return { ...row, employeeId: empA.id, startsAt: bNext.startsAt, endsAt: bNext.endsAt };
      return row;
    });
    assertDraftPlacement({
      shift: shiftA,
      employee: empB,
      startsAt: aNext.startsAt,
      endsAt: aNext.endsAt,
      timeZone: tzA,
      assignments: proposed,
      ignoreShiftIds: [shiftA.id],
    });
    assertDraftPlacement({
      shift: shiftB,
      employee: empA,
      startsAt: bNext.startsAt,
      endsAt: bNext.endsAt,
      timeZone: tzB,
      assignments: proposed,
      ignoreShiftIds: [shiftB.id],
    });

    shiftDelta(shiftA, a, aNext, ctx.org.id);
    shiftDelta(shiftB, b, bNext, ctx.org.id);
    a.employeeId = empB.id;
    a.startsAt = aNext.startsAt;
    a.endsAt = aNext.endsAt;
    a.version++;
    a.updatedAt = now();
    b.employeeId = empA.id;
    b.startsAt = bNext.startsAt;
    b.endsAt = bNext.endsAt;
    b.version++;
    b.updatedAt = now();
    workforceAudit(ctx.org.id, ctx.user.id, "roster.draft_swapped", shiftA.id, `${empA.fullName} ↔ ${empB.fullName}`);
    commit();
    revalidatePath("/employer/roster");
  });
}
