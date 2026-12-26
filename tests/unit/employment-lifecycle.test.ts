import { describe, expect, it } from "vitest";
import {
  canUseActiveWorkplaceActions,
  employmentStatusLabel,
  formatEmploymentPickerLabel,
  isGettingStartedEmployment,
  isFormerEmployment,
  isOnApprovedLeave,
  myJobLifecycleCopy,
  teamMemberNextAction,
} from "@/lib/workforce/employment-lifecycle";
import { employeeInTeamTab, parseTeamListTab, resolveTeamDetailTab } from "@/lib/workforce/team-list";
import type { Employee } from "@/lib/domain/workforce";

const baseEmp = (over: Partial<Employee> = {}): Employee =>
  ({
    id: "emp_x",
    orgId: "org_x",
    fullName: "Alex Example",
    email: "a@example.com",
    workplaceIds: ["wp1"],
    roleTitle: "Barista",
    skills: [],
    qualifications: [],
    employmentTypes: ["casual"],
    startDate: "2026-01-01",
    status: "active",
    leave: [],
    version: 1,
    createdAt: "2026-01-01",
    updatedAt: "2026-01-01",
    ...over,
  }) as Employee;

describe("employment lifecycle helpers", () => {
  it("gettingStarted is only pending/onboarding — never ended or inactive", () => {
    expect(isGettingStartedEmployment("pending")).toBe(true);
    expect(isGettingStartedEmployment("onboarding")).toBe(true);
    expect(isGettingStartedEmployment("active")).toBe(false);
    expect(isGettingStartedEmployment("inactive")).toBe(false);
    expect(isGettingStartedEmployment("ended")).toBe(false);
  });

  it("formats picker labels with dates and status", () => {
    expect(
      formatEmploymentPickerLabel({
        roleTitle: "Barista",
        orgName: "Northwind",
        status: "active",
        startDate: "2026-01-01",
      }),
    ).toBe("Barista · Northwind · Active · from 2026-01-01");

    expect(
      formatEmploymentPickerLabel({
        roleTitle: "Barista",
        orgName: "Northwind",
        status: "ended",
        startDate: "2026-01-01",
        endDate: "2026-06-30",
      }),
    ).toBe("Barista · Northwind · Ended · 2026-01-01 → 2026-06-30");
  });

  it("myJobLifecycleCopy never treats ended as getting started", () => {
    const ended = myJobLifecycleCopy({
      employee: { status: "ended", roleTitle: "Barista", endDate: "2026-06-30", leave: [] },
      orgName: "Northwind",
      openOnboardingTasks: 3,
    });
    expect(ended.gettingStarted).toBe(false);
    expect(ended.former).toBe(true);
    expect(ended.title).toBe("Employment ended");
    expect(ended.heroDetail).toMatch(/historical pay/i);

    const onboarding = myJobLifecycleCopy({
      employee: { status: "onboarding", roleTitle: "Barista", leave: [] },
      orgName: "Northwind",
      openOnboardingTasks: 2,
    });
    expect(onboarding.gettingStarted).toBe(true);
    expect(onboarding.title).toMatch(/day one/i);
  });

  it("acknowledges approved leave for active employees", () => {
    const now = new Date("2026-03-15T12:00:00.000Z");
    const leave = [
      {
        id: "l1",
        employeeId: "emp_x",
        kind: "annual" as const,
        startsAt: "2026-03-10T00:00:00.000Z",
        endsAt: "2026-03-20T23:59:59.000Z",
        status: "approved" as const,
      },
    ];
    expect(isOnApprovedLeave(leave, now)).toBe(true);
    const copy = myJobLifecycleCopy({
      employee: { status: "active", roleTitle: "Barista", leave },
      orgName: "Northwind",
      openOnboardingTasks: 0,
      now,
    });
    expect(copy.onLeave).toBe(true);
    expect(copy.title).toMatch(/on leave/i);
  });

  it("disables workplace actions for former employment", () => {
    expect(canUseActiveWorkplaceActions("active")).toBe(true);
    expect(canUseActiveWorkplaceActions("onboarding")).toBe(false);
    expect(canUseActiveWorkplaceActions("pending")).toBe(false);
    expect(canUseActiveWorkplaceActions("ended")).toBe(false);
    expect(canUseActiveWorkplaceActions("inactive")).toBe(false);
    expect(isFormerEmployment("ended")).toBe(true);
    expect(employmentStatusLabel("onboarding")).toBe("Onboarding");
  });

  it("teamMemberNextAction surfaces readiness / end state", () => {
    expect(teamMemberNextAction(baseEmp({ status: "onboarding" }), 2)).toBe("2 onboarding open");
    expect(teamMemberNextAction(baseEmp({ status: "ended", endDate: "2026-06-01" }))).toBe("Ended 2026-06-01");
    expect(teamMemberNextAction(baseEmp({ maxWeeklyHours: 20 }))).toBe("20 hrs/wk");
  });
});

describe("My Team directory tabs", () => {
  it("filters Active / Onboarding / Former by employment status", () => {
    const active = baseEmp({ status: "active" });
    const onboarding = baseEmp({ id: "o", status: "onboarding" });
    const pending = baseEmp({ id: "p", status: "pending" });
    const ended = baseEmp({ id: "e", status: "ended" });
    const inactive = baseEmp({ id: "i", status: "inactive" });

    expect(employeeInTeamTab(active, "active")).toBe(true);
    expect(employeeInTeamTab(onboarding, "active")).toBe(false);
    expect(employeeInTeamTab(onboarding, "onboarding")).toBe(true);
    expect(employeeInTeamTab(pending, "onboarding")).toBe(true);
    expect(employeeInTeamTab(ended, "former")).toBe(true);
    expect(employeeInTeamTab(inactive, "former")).toBe(true);
    expect(employeeInTeamTab(active, "former")).toBe(false);
  });

  it("maps legacy URL tabs and merges activity/timeline into history", () => {
    expect(parseTeamListTab(null)).toBe("active");
    expect(parseTeamListTab("archived")).toBe("former");
    expect(parseTeamListTab("admins")).toBe("active");
    expect(parseTeamListTab("onboarding")).toBe("onboarding");
    expect(resolveTeamDetailTab("activity")).toBe("history");
    expect(resolveTeamDetailTab("timeline")).toBe("history");
    expect(resolveTeamDetailTab("employment")).toBe("employment");
  });
});
