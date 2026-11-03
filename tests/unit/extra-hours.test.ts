import { describe, expect, it } from "vitest";
import type { ExtraHoursRequest, ShiftAssignment, ShiftDemand } from "@/lib/domain/workforce";
import type { InternalOption } from "@/lib/workforce/coverage";
import {
  decideExtraHoursAtomic,
  validateExtraHoursRequestCreate,
  withdrawExtraHoursRequest,
} from "@/lib/workforce/extra-hours";
import { assertWorkplaceRosterScope, workplaceAllowedForLocations } from "@/lib/workforce/workplace-scope";

const shift: ShiftDemand = {
  id: "shf_xh",
  orgId: "org_x",
  workplaceId: "wp_main",
  workplaceLabel: "Sydney Flagship",
  roleTitle: "Barista",
  requiredSkills: [],
  preferredSkills: [],
  requiredQualifications: [],
  startsAt: new Date(Date.now() + 3 * 86400_000).toISOString(),
  endsAt: new Date(Date.now() + 3 * 86400_000 + 8 * 3600_000).toISOString(),
  timezone: "Australia/Sydney",
  requiredHeadcount: 2,
  breaks: [],
  status: "published",
  revision: 1,
  createdBy: "usr_mgr",
  createdAt: "2026-11-01T00:00:00.000Z",
  updatedAt: "2026-11-01T00:00:00.000Z",
};

function eligibleOption(employeeId: string): InternalOption {
  return {
    employeeId,
    name: "Worker",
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

function pendingReq(over: Partial<ExtraHoursRequest> = {}): ExtraHoursRequest {
  return {
    id: "xhr_1",
    orgId: "org_x",
    employeeId: "emp_a",
    shiftId: shift.id,
    status: "pending",
    createdAt: "2026-11-02T00:00:00.000Z",
    updatedAt: "2026-11-02T00:00:00.000Z",
    ...over,
  };
}

describe("extra hours domain", () => {
  it("rejects create when already pending", () => {
    const err = validateExtraHoursRequestCreate({
      employeeId: "emp_a",
      shift,
      option: eligibleOption("emp_a"),
      existingPending: [pendingReq()],
    });
    expect(err).toMatch(/already have a pending/i);
  });

  it("approve creates accepted assignment", () => {
    const req = pendingReq();
    const assignments: ShiftAssignment[] = [];
    const result = decideExtraHoursAtomic({
      req,
      approve: true,
      shift,
      option: eligibleOption("emp_a"),
      assignments,
      now: "2026-11-03T00:00:00.000Z",
      actorId: "usr_mgr",
      newId: (p) => `${p}_new`,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(req.status).toBe("approved");
    expect(result.newAssignment?.status).toBe("accepted");
    expect(assignments).toHaveLength(1);
  });

  it("deny closes without assignment", () => {
    const req = pendingReq();
    const result = decideExtraHoursAtomic({
      req,
      approve: false,
      shift,
      option: eligibleOption("emp_a"),
      assignments: [],
      now: "2026-11-03T00:00:00.000Z",
      actorId: "usr_mgr",
      newId: (p) => `${p}_x`,
    });
    expect(result.ok).toBe(true);
    expect(req.status).toBe("declined");
  });

  it("idempotent approve retry returns ok", () => {
    const req = pendingReq({ status: "approved", decidedBy: "usr_mgr" });
    const result = decideExtraHoursAtomic({
      req,
      approve: true,
      shift,
      option: eligibleOption("emp_a"),
      assignments: [],
      now: "2026-11-03T00:00:00.000Z",
      actorId: "usr_mgr",
      newId: (p) => `${p}_y`,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.idempotent).toBe(true);
  });

  it("withdraw only by requester while pending", () => {
    const req = pendingReq();
    expect(withdrawExtraHoursRequest({ req, actorEmployeeId: "emp_other", now: "2026-11-03T01:00:00.000Z" }).ok).toBe(false);
    expect(withdrawExtraHoursRequest({ req, actorEmployeeId: "emp_a", now: "2026-11-03T01:00:00.000Z" }).ok).toBe(true);
    expect(req.status).toBe("withdrawn");
  });
});

describe("workplace roster scope", () => {
  it("allows all locations", () => {
    expect(workplaceAllowedForLocations("all", { label: "Anywhere" })).toBe(true);
  });

  it("matches city token inside workplace label", () => {
    expect(workplaceAllowedForLocations(["Sydney"], { label: "Sydney Flagship" })).toBe(true);
    expect(workplaceAllowedForLocations(["Melbourne"], { label: "Sydney Flagship" })).toBe(false);
  });

  it("assert returns error outside scope", () => {
    expect(assertWorkplaceRosterScope(["Melbourne"], { label: "Sydney Flagship" })).toMatch(/locations/i);
    expect(assertWorkplaceRosterScope(["Sydney"], { label: "Sydney Flagship" })).toBeNull();
  });
});
