import { describe, expect, it } from "vitest";
import type { ShiftAssignment, ShiftDemand, ShiftSwapRequest } from "@/lib/domain/workforce";
import type { InternalOption } from "@/lib/workforce/coverage";
import {
  approveShiftSwapAtomic,
  respondToShiftSwap,
  validateSwapRequestCreate,
  withdrawShiftSwapRequest,
} from "@/lib/workforce/shift-swap";

const shift: ShiftDemand = {
  id: "shf_1",
  orgId: "org_x",
  workplaceId: "wp_main",
  workplaceLabel: "Main",
  roleTitle: "Barista",
  requiredSkills: [],
  preferredSkills: [],
  requiredQualifications: [],
  startsAt: new Date(Date.now() + 3 * 86400_000).toISOString(),
  endsAt: new Date(Date.now() + 3 * 86400_000 + 8 * 3600_000).toISOString(),
  timezone: "Australia/Sydney",
  requiredHeadcount: 1,
  breaks: [],
  status: "published",
  revision: 1,
  createdBy: "usr_mgr",
  createdAt: "2026-11-01T00:00:00.000Z",
  updatedAt: "2026-11-01T00:00:00.000Z",
};

function assignment(over: Partial<ShiftAssignment> = {}): ShiftAssignment {
  return {
    id: "asn_1",
    orgId: "org_x",
    shiftId: shift.id,
    employeeId: "emp_from",
    startsAt: shift.startsAt,
    endsAt: shift.endsAt,
    status: "confirmed",
    version: 2,
    createdAt: "2026-11-01T00:00:00.000Z",
    updatedAt: "2026-11-01T00:00:00.000Z",
    ...over,
  };
}

function eligibleOption(employeeId: string): InternalOption {
  return {
    employeeId,
    name: "Cover Person",
    status: "eligible_full",
    coverage: {
      coveredIntervals: [{ startsAt: shift.startsAt, endsAt: shift.endsAt }],
      coveredMs: 8 * 3600_000,
      totalMs: 8 * 3600_000,
      status: "fully_covers",
      reasons: [],
      codes: [],
    },
    reasons: [],
    codes: [],
  };
}

function swapReq(over: Partial<ShiftSwapRequest> = {}): ShiftSwapRequest {
  return {
    id: "swp_1",
    orgId: "org_x",
    assignmentId: "asn_1",
    shiftId: shift.id,
    fromEmployeeId: "emp_from",
    toEmployeeId: "emp_to",
    status: "accepted",
    fromAssignmentVersion: 2,
    version: 1,
    createdAt: "2026-11-02T00:00:00.000Z",
    updatedAt: "2026-11-02T00:00:00.000Z",
    ...over,
  };
}

describe("shift swap / cover", () => {
  it("rejects create when cover person is unavailable", () => {
    const err = validateSwapRequestCreate({
      assignment: assignment(),
      shift,
      fromEmployeeId: "emp_from",
      toEmployeeId: "emp_to",
      toOption: { ...eligibleOption("emp_to"), status: "unavailable", reasons: ["Approved leave"] },
      existingOpen: [],
    });
    expect(err).toMatch(/not eligible/i);
  });

  it("atomically reassigns on approve with version check", () => {
    const asn = assignment();
    const assignments = [asn];
    const req = swapReq();
    const result = approveShiftSwapAtomic({
      req,
      assignment: asn,
      shift,
      toOption: eligibleOption("emp_to"),
      assignments,
      now: "2026-11-03T00:00:00.000Z",
      actorId: "usr_mgr",
      newId: (p) => `${p}_new`,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(asn.status).toBe("withdrawn");
    expect(asn.version).toBe(3);
    expect(result.newAssignment?.employeeId).toBe("emp_to");
    expect(result.newAssignment?.status).toBe("confirmed");
    expect(assignments[0]?.id).toBe("asn_new");
    expect(req.status).toBe("approved");
    expect(req.resultingAssignmentId).toBe("asn_new");
  });

  it("aborts approve with no writes when assignment version mismatches", () => {
    const asn = assignment({ version: 9, status: "confirmed" });
    const assignments = [asn];
    const req = swapReq({ fromAssignmentVersion: 2, status: "accepted" });
    const result = approveShiftSwapAtomic({
      req,
      assignment: asn,
      shift,
      toOption: eligibleOption("emp_to"),
      assignments,
      now: "2026-11-03T00:00:00.000Z",
      actorId: "usr_mgr",
      newId: (p) => `${p}_x`,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/changed/i);
    expect(asn.status).toBe("confirmed");
    expect(asn.version).toBe(9);
    expect(assignments).toHaveLength(1);
    expect(req.status).toBe("accepted");
  });

  it("requires targeted recipient accept before manager approve", () => {
    const asn = assignment();
    const req = swapReq({ status: "requested" });
    const result = approveShiftSwapAtomic({
      req,
      assignment: asn,
      shift,
      toOption: eligibleOption("emp_to"),
      assignments: [asn],
      now: "2026-11-03T00:00:00.000Z",
      actorId: "usr_mgr",
      newId: (p) => `${p}_y`,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/must accept/i);
    expect(asn.status).toBe("confirmed");
  });

  it("respond + withdraw helpers update status", () => {
    const req = swapReq({ status: "requested" });
    expect(respondToShiftSwap({ req, responderEmployeeId: "emp_to", response: "accept", now: "2026-11-03T01:00:00.000Z" }).ok).toBe(true);
    expect(req.status).toBe("accepted");
    expect(withdrawShiftSwapRequest({ req, actorEmployeeId: "emp_from", now: "2026-11-03T02:00:00.000Z" }).ok).toBe(true);
    expect(req.status).toBe("withdrawn");
  });

  it("open cover approve withdraws without reassignment", () => {
    const asn = assignment();
    const assignments = [asn];
    const req = swapReq({ toEmployeeId: undefined, status: "requested" });
    const result = approveShiftSwapAtomic({
      req,
      assignment: asn,
      shift,
      assignments,
      now: "2026-11-03T00:00:00.000Z",
      actorId: "usr_mgr",
      newId: (p) => `${p}_z`,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(asn.status).toBe("withdrawn");
    expect(result.newAssignment).toBeNull();
    expect(assignments).toHaveLength(1);
  });
});
