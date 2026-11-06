import { describe, expect, it } from "vitest";
import type { DemoState } from "@/server/demo/state";
import { employerTodayTasks, isActiveShiftRisk } from "@/server/services/today";

const NOW = new Date("2026-11-03T06:00:00.000Z");

function baseState(partial: Partial<DemoState> = {}): DemoState {
  return {
    users: [],
    organisations: [],
    members: [],
    jobs: [],
    candidates: [],
    applications: [],
    conversations: [],
    notifications: [],
    permissionSets: [],
    ...partial,
  } as DemoState;
}

describe("isActiveShiftRisk", () => {
  it("keeps in-progress and future windows", () => {
    expect(isActiveShiftRisk("2026-11-03T10:00:00.000Z", NOW)).toBe(true);
    expect(isActiveShiftRisk("2026-11-03T06:00:00.000Z", NOW)).toBe(true);
  });

  it("skips windows that already ended", () => {
    expect(isActiveShiftRisk("2026-11-03T05:59:00.000Z", NOW)).toBe(false);
  });
});

describe("employerTodayTasks stale gap filter", () => {
  it("omits past gap and cover-confirm tasks but keeps future ones", () => {
    const orgId = "org_1";
    const state = baseState({
      shiftDemands: [
        {
          id: "sh_past",
          orgId,
          workplaceId: "wp",
          workplaceLabel: "Pitt St",
          roleTitle: "Retail",
          startsAt: "2026-11-02T22:00:00.000Z",
          endsAt: "2026-11-03T02:00:00.000Z",
          timezone: "Australia/Sydney",
          requiredHeadcount: 2,
          requiredSkills: [],
          requiredQualifications: [],
          status: "published",
          revision: 1,
          createdAt: "2026-11-01T00:00:00.000Z",
          updatedAt: "2026-11-01T00:00:00.000Z",
        },
        {
          id: "sh_future",
          orgId,
          workplaceId: "wp",
          workplaceLabel: "Pitt St",
          roleTitle: "Retail",
          startsAt: "2026-11-03T08:00:00.000Z",
          endsAt: "2026-11-03T12:00:00.000Z",
          timezone: "Australia/Sydney",
          requiredHeadcount: 1,
          requiredSkills: [],
          requiredQualifications: [],
          status: "published",
          revision: 1,
          createdAt: "2026-11-01T00:00:00.000Z",
          updatedAt: "2026-11-01T00:00:00.000Z",
        },
      ],
      shiftAssignments: [
        {
          id: "asn_past",
          orgId,
          shiftId: "sh_past",
          employeeId: "emp_1",
          startsAt: "2026-11-02T22:00:00.000Z",
          endsAt: "2026-11-03T02:00:00.000Z",
          status: "accepted",
          version: 1,
          createdAt: "2026-11-01T00:00:00.000Z",
          updatedAt: "2026-11-01T00:00:00.000Z",
        },
        {
          id: "asn_future",
          orgId,
          shiftId: "sh_future",
          employeeId: "emp_1",
          startsAt: "2026-11-03T08:00:00.000Z",
          endsAt: "2026-11-03T12:00:00.000Z",
          status: "accepted",
          version: 1,
          createdAt: "2026-11-01T00:00:00.000Z",
          updatedAt: "2026-11-01T00:00:00.000Z",
        },
      ],
      employees: [
        {
          id: "emp_1",
          orgId,
          fullName: "Ava",
          email: "ava@demo",
          roleTitle: "Retail",
          employmentTypes: ["casual"],
          startDate: "2026-01-01",
          status: "active",
          workplaceIds: ["wp"],
          skills: [],
          qualifications: [],
          leave: [],
          teamAccess: "user",
          version: 1,
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
        },
      ],
    } as unknown as Partial<DemoState>);

    const tasks = employerTodayTasks(state, orgId, NOW);
    const ids = tasks.map((t) => t.id);

    expect(ids.some((id) => id.startsWith("gap_sh_past"))).toBe(false);
    expect(ids).not.toContain("confirm_asn_past");
    const futureGaps = tasks.filter((task) => task.id.startsWith("gap_sh_future"));
    expect(futureGaps).toHaveLength(1);
    expect(futureGaps[0]?.href).toContain("shiftId=sh_future");
    expect(ids).toContain("confirm_asn_future");
  });
});
