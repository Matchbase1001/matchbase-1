import type { ExtraHoursRequest, ShiftAssignment, ShiftDemand } from "@/lib/domain/workforce";
import type { InternalOption } from "@/lib/workforce/coverage";

export type ExtraHoursDecision = "approve" | "decline";

export function validateExtraHoursRequestCreate(input: {
  employeeId: string;
  shift: ShiftDemand;
  option?: InternalOption;
  existingPending: ExtraHoursRequest[];
}): string | null {
  if (input.shift.status === "cancelled") return "Cannot request hours on a cancelled shift.";
  if (new Date(input.shift.startsAt).getTime() <= Date.now()) return "This shift has already started.";
  if (
    input.existingPending.some(
      (r) => r.employeeId === input.employeeId && r.shiftId === input.shift.id && r.status === "pending",
    )
  ) {
    return "You already have a pending request for this shift.";
  }
  if (!input.option || input.option.status === "unavailable") {
    return `This shift is not open to you: ${input.option?.reasons.join("; ") ?? "not eligible"}.`;
  }
  return null;
}

export function maybeExpireExtraHoursRequest(
  req: ExtraHoursRequest,
  shift: Pick<ShiftDemand, "startsAt"> | undefined,
  nowIso: string,
): boolean {
  if (req.status !== "pending") return false;
  if (shift && new Date(shift.startsAt).getTime() <= new Date(nowIso).getTime()) {
    req.status = "expired";
    req.updatedAt = nowIso;
    return true;
  }
  return false;
}

export type AtomicExtraHoursApproveResult =
  | { ok: true; newAssignment: ShiftAssignment | null; idempotent?: boolean }
  | { ok: false; error: string };

/**
 * Apply an employer decision. Approval stages an accepted assignment when the
 * employee is still eligible and does not already hold a live assignment.
 * Mutates `req` (and optionally `assignments`) only on success.
 */
export function decideExtraHoursAtomic(input: {
  req: ExtraHoursRequest;
  approve: boolean;
  shift: ShiftDemand | undefined;
  option?: InternalOption;
  assignments: ShiftAssignment[];
  now: string;
  actorId: string;
  newId: (prefix: string) => string;
}): AtomicExtraHoursApproveResult {
  const { req } = input;

  if (req.status === (input.approve ? "approved" : "declined")) {
    return { ok: true, newAssignment: null, idempotent: true };
  }
  if (req.status !== "pending") {
    return { ok: false, error: "This request has already been decided." };
  }

  if (input.shift && new Date(input.shift.startsAt).getTime() <= new Date(input.now).getTime()) {
    req.status = "expired";
    req.updatedAt = input.now;
    return { ok: false, error: "This shift has already started; the request has expired." };
  }

  if (!input.approve) {
    req.status = "declined";
    req.decidedBy = input.actorId;
    req.updatedAt = input.now;
    return { ok: true, newAssignment: null };
  }

  if (!input.shift) {
    return { ok: false, error: "Shift not found." };
  }

  const option = input.option;
  const interval = option?.coverage.coveredIntervals[0];
  if (!interval || !option || option.status === "unavailable") {
    req.status = "declined";
    req.decidedBy = input.actorId;
    req.updatedAt = input.now;
    return {
      ok: false,
      error: "The employee is no longer eligible for this shift, so the request was closed instead.",
    };
  }

  const exists = input.assignments.some(
    (a) =>
      a.shiftId === input.shift!.id &&
      a.employeeId === req.employeeId &&
      a.status !== "declined" &&
      a.status !== "withdrawn",
  );

  let staged: ShiftAssignment | null = null;
  if (!exists) {
    staged = {
      id: input.newId("asn"),
      orgId: req.orgId,
      shiftId: input.shift.id,
      employeeId: req.employeeId,
      startsAt: interval.startsAt,
      endsAt: interval.endsAt,
      status: "accepted",
      version: 1,
      createdAt: input.now,
      updatedAt: input.now,
    };
    input.assignments.unshift(staged);
  }

  req.status = "approved";
  req.decidedBy = input.actorId;
  req.updatedAt = input.now;
  return { ok: true, newAssignment: staged };
}

export function withdrawExtraHoursRequest(input: {
  req: ExtraHoursRequest;
  actorEmployeeId: string;
  now: string;
}): { ok: true } | { ok: false; error: string } {
  if (input.req.employeeId !== input.actorEmployeeId) {
    return { ok: false, error: "Only the requester can withdraw this request." };
  }
  if (input.req.status !== "pending") {
    return { ok: false, error: "Only a pending request can be withdrawn." };
  }
  input.req.status = "withdrawn";
  input.req.updatedAt = input.now;
  return { ok: true };
}
