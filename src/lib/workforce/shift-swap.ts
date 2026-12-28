import type { ShiftAssignment, ShiftDemand, ShiftSwapRequest } from "@/lib/domain/workforce";
import { fatalPlacementReason, type InternalOption } from "@/lib/workforce/coverage";

export type SwapDecision = "approve" | "reject";
export type SwapResponse = "accept" | "decline";

const LIVE: ReadonlySet<string> = new Set(["proposed", "accepted", "confirmed"]);
const OPEN_FOR_RESPONSE: ReadonlySet<string> = new Set(["requested"]);
const OPEN_FOR_DECIDE: ReadonlySet<string> = new Set(["requested", "accepted"]);

export function isLiveAssignmentStatus(status: string) {
  return LIVE.has(status);
}

/** Expire a request when past expiresAt or the underlying shift has started. */
export function maybeExpireSwapRequest(
  req: ShiftSwapRequest,
  shift: Pick<ShiftDemand, "startsAt"> | undefined,
  nowIso: string,
): boolean {
  if (
    req.status === "approved" ||
    req.status === "rejected" ||
    req.status === "withdrawn" ||
    req.status === "expired" ||
    req.status === "declined"
  ) {
    return false;
  }
  const now = new Date(nowIso).getTime();
  if (req.expiresAt && new Date(req.expiresAt).getTime() <= now) {
    req.status = "expired";
    req.updatedAt = nowIso;
    req.version++;
    return true;
  }
  if (shift && new Date(shift.startsAt).getTime() <= now) {
    req.status = "expired";
    req.updatedAt = nowIso;
    req.version++;
    return true;
  }
  return false;
}

export function validateSwapRequestCreate(input: {
  assignment: ShiftAssignment;
  shift: ShiftDemand;
  fromEmployeeId: string;
  toEmployeeId?: string;
  toOption?: InternalOption;
  existingOpen: ShiftSwapRequest[];
}): string | null {
  if (input.assignment.employeeId !== input.fromEmployeeId) return "This assignment is not yours.";
  if (!isLiveAssignmentStatus(input.assignment.status)) return "Only an active assignment can be swapped.";
  if (input.shift.status === "cancelled") return "Cannot swap a cancelled shift.";
  if (new Date(input.shift.startsAt).getTime() <= Date.now()) return "This shift has already started.";
  if (
    input.existingOpen.some(
      (r) => r.assignmentId === input.assignment.id && (r.status === "requested" || r.status === "accepted"),
    )
  ) {
    return "An open swap/cover request already exists for this assignment.";
  }
  if (input.toEmployeeId) {
    if (input.toEmployeeId === input.fromEmployeeId) return "Cannot swap with yourself.";
    // Someone who hasn't set their availability can still be asked: they accept or decline, and a manager approves.
    // Anyone with a hard block (leave, can't-work hours, already working, not qualified) can't.
    const unconfirmedButFree = input.toOption?.status === "needs_confirmation" && !fatalPlacementReason(input.toOption);
    if (!input.toOption || input.toOption.status === "unavailable" || input.toOption.status === "unverified" || (input.toOption.status === "needs_confirmation" && !unconfirmedButFree)) {
      return `Cover person is not eligible (${input.toOption?.status.replaceAll("_", " ") ?? "unknown"}): ${input.toOption?.reasons.join("; ") || "not eligible"}.`;
    }
  }
  return null;
}

export type AtomicSwapApproveResult =
  | { ok: true; withdrawnAssignmentId: string; newAssignment: ShiftAssignment | null }
  | { ok: false; error: string };

/**
 * Atomically withdraw the from-assignment and (when targeted) create a replacement
 * for the cover employee. Version mismatch or eligibility failure aborts with no writes.
 */
export function approveShiftSwapAtomic(input: {
  req: ShiftSwapRequest;
  assignment: ShiftAssignment;
  shift: ShiftDemand;
  toOption?: InternalOption;
  assignments: ShiftAssignment[];
  now: string;
  actorId: string;
  newId: (prefix: string) => string;
}): AtomicSwapApproveResult {
  const { req, assignment, shift } = input;

  if (!OPEN_FOR_DECIDE.has(req.status)) {
    return { ok: false, error: "This swap can no longer be approved." };
  }
  if (req.toEmployeeId && req.status !== "accepted") {
    return { ok: false, error: "The cover person must accept before a manager can approve." };
  }
  if (assignment.version !== req.fromAssignmentVersion) {
    return { ok: false, error: "The assignment changed since this request. Refresh and try again." };
  }
  if (!isLiveAssignmentStatus(assignment.status)) {
    return { ok: false, error: "The original assignment is no longer active." };
  }
  if (assignment.id !== req.assignmentId || assignment.employeeId !== req.fromEmployeeId) {
    return { ok: false, error: "Assignment does not match this swap request." };
  }

  const originalStatus = assignment.status;
  let stagedNew: ShiftAssignment | null = null;

  if (req.toEmployeeId) {
    const option = input.toOption;
    // They accepted the swap, which confirms they can work it even with no availability on file.
    const unconfirmedButFree = option?.status === "needs_confirmation" && !fatalPlacementReason(option);
    if (!option || (option.status !== "eligible_full" && option.status !== "eligible_partial" && !unconfirmedButFree)) {
      return { ok: false, error: `Cover person is no longer eligible (${option?.status.replaceAll("_", " ") ?? "unknown"}).` };
    }
    const interval = unconfirmedButFree ? { startsAt: assignment.startsAt, endsAt: assignment.endsAt } : option.coverage.coveredIntervals[0];
    if (!interval) return { ok: false, error: "Cover person covers no part of this shift." };
    const exists = input.assignments.some(
      (a) =>
        a.shiftId === shift.id &&
        a.employeeId === req.toEmployeeId &&
        a.status !== "declined" &&
        a.status !== "withdrawn" &&
        a.id !== assignment.id,
    );
    if (exists) return { ok: false, error: "Cover person already has a live assignment on this shift." };

    stagedNew = {
      id: input.newId("asn"),
      orgId: req.orgId,
      shiftId: shift.id,
      employeeId: req.toEmployeeId,
      startsAt: interval.startsAt,
      endsAt: interval.endsAt,
      status: originalStatus === "confirmed" ? "confirmed" : "accepted",
      version: 1,
      createdAt: input.now,
      updatedAt: input.now,
    };
  }

  // Commit after all checks — withdraw + optional reassignment + request status.
  assignment.status = "withdrawn";
  assignment.version++;
  assignment.updatedAt = input.now;

  if (stagedNew) {
    input.assignments.unshift(stagedNew);
    req.resultingAssignmentId = stagedNew.id;
  }

  req.status = "approved";
  req.decidedBy = input.actorId;
  req.decidedAt = input.now;
  req.updatedAt = input.now;
  req.version++;

  return { ok: true, withdrawnAssignmentId: assignment.id, newAssignment: stagedNew };
}

export function respondToShiftSwap(input: {
  req: ShiftSwapRequest;
  responderEmployeeId: string;
  response: SwapResponse;
  now: string;
}): { ok: true } | { ok: false; error: string } {
  if (!OPEN_FOR_RESPONSE.has(input.req.status)) {
    return { ok: false, error: "This swap can no longer be responded to." };
  }
  if (!input.req.toEmployeeId) {
    return { ok: false, error: "Open cover requests are decided by a manager, not accepted by claim." };
  }
  if (input.req.toEmployeeId !== input.responderEmployeeId) {
    return { ok: false, error: "This swap was not offered to you." };
  }
  input.req.status = input.response === "accept" ? "accepted" : "declined";
  input.req.respondedAt = input.now;
  input.req.updatedAt = input.now;
  input.req.version++;
  return { ok: true };
}

export function rejectShiftSwap(input: {
  req: ShiftSwapRequest;
  actorId: string;
  now: string;
}): { ok: true } | { ok: false; error: string } {
  if (input.req.status === "approved" || input.req.status === "rejected" || input.req.status === "withdrawn" || input.req.status === "expired" || input.req.status === "declined") {
    return { ok: false, error: "This swap can no longer be rejected." };
  }
  if (!OPEN_FOR_DECIDE.has(input.req.status)) {
    return { ok: false, error: "This swap can no longer be rejected." };
  }
  input.req.status = "rejected";
  input.req.decidedBy = input.actorId;
  input.req.decidedAt = input.now;
  input.req.updatedAt = input.now;
  input.req.version++;
  return { ok: true };
}

export function withdrawShiftSwapRequest(input: {
  req: ShiftSwapRequest;
  actorEmployeeId: string;
  now: string;
}): { ok: true } | { ok: false; error: string } {
  if (input.req.fromEmployeeId !== input.actorEmployeeId) {
    return { ok: false, error: "Only the requester can withdraw this swap." };
  }
  if (input.req.status !== "requested" && input.req.status !== "accepted") {
    return { ok: false, error: "Only an open swap can be withdrawn." };
  }
  input.req.status = "withdrawn";
  input.req.updatedAt = input.now;
  input.req.version++;
  return { ok: true };
}
