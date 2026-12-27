import { describe, expect, it } from "vitest";
import type { DemoState } from "@/server/demo/state";
import type { Employee, ShiftDemand } from "@/lib/domain/workforce";
import { internalOptions } from "@/server/services/workforce";
import { ensureWorkforce } from "@/server/demo/workforce-backfill";

/**
 * Live Schedule loads a workforce slice with no demo organisations.
 * Opening a created shift asks for cover options from that slice.
 * Demo keeps a full store, so the same click works there.
 */
function liveSlice(): DemoState {
  const employee = {
    id: "emp_live",
    orgId: "org_live",
    fullName: "Alex Chen",
    email: "alex@example.test",
    workplaceIds: ["wp_live"],
    roleTitle: "Team member",
    skills: [],
    qualifications: [],
    employmentTypes: ["casual"],
    startDate: "2026-01-01",
    status: "active",
    leave: [],
    rulesVerified: true,
    version: 1,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  } as Employee;
  const shift = {
    id: "shift_live",
    orgId: "org_live",
    workplaceId: "wp_live",
    workplaceLabel: "Melbourne",
    roleTitle: "Team member",
    requiredSkills: [],
    preferredSkills: [],
    requiredQualifications: [],
    startsAt: "2026-12-28T01:00:00.000Z",
    endsAt: "2026-12-28T06:00:00.000Z",
    timezone: "Australia/Melbourne",
    requiredHeadcount: 1,
    breaks: [],
    status: "draft",
    revision: 1,
    createdBy: "usr_owner",
    createdAt: "2026-12-27T00:00:00.000Z",
    updatedAt: "2026-12-27T00:00:00.000Z",
  } as ShiftDemand;
  return {
    employees: [employee],
    shiftDemands: [shift],
    shiftAssignments: [
      {
        id: "asn_live",
        orgId: "org_live",
        shiftId: shift.id,
        employeeId: employee.id,
        startsAt: shift.startsAt,
        endsAt: shift.endsAt,
        status: "proposed",
        version: 1,
        createdAt: shift.createdAt,
        updatedAt: shift.updatedAt,
      },
    ],
    shiftSwapRequests: [],
    extraHoursRequests: [],
    timesheets: [],
  } as unknown as DemoState;
}

describe("opening a live created shift", () => {
  it("builds cover options from a live workforce slice", () => {
    const state = liveSlice();
    const shift = state.shiftDemands![0]!;
    const options = internalOptions(state, shift);
    expect(options).toHaveLength(1);
    expect(options[0]?.employeeId).toBe("emp_live");
  });

  it("does not run demo backfill when the slice has no organisations", () => {
    const state = liveSlice();
    expect(() => ensureWorkforce(state)).not.toThrow();
    expect(state.employees).toHaveLength(1);
  });

  it("still scores a person whose saved availability is missing lists", () => {
    const state = liveSlice();
    const employee = state.employees![0]!;
    employee.availability = {
      timezone: "Australia/Melbourne",
      days: {
        mon: { status: "available", blocks: [{ start: 0, end: 1440 }] },
        tue: { status: "available", blocks: [{ start: 0, end: 1440 }] },
        wed: { status: "available", blocks: [{ start: 0, end: 1440 }] },
        thu: { status: "available", blocks: [{ start: 0, end: 1440 }] },
        fri: { status: "available", blocks: [{ start: 0, end: 1440 }] },
        sat: { status: "available", blocks: [{ start: 0, end: 1440 }] },
        sun: { status: "available", blocks: [{ start: 0, end: 1440 }] },
      },
    } as Employee["availability"];
    const options = internalOptions(state, state.shiftDemands![0]!);
    expect(options[0]?.status).toBe("eligible_full");
  });
});
