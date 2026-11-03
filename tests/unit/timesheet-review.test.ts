import { describe, expect, it } from "vitest";
import type { AttendanceCorrection, ShiftAssignment, Timesheet } from "@/lib/domain/workforce";
import {
  CLEAN_VARIANCE_MINUTES,
  approvalDisplay,
  buildTimesheetReviewHref,
  compactVarianceSignal,
  compareScheduledVsActual,
  correctionDisplay,
  isBulkApproveEligible,
  parseTimesheetReviewQuery,
  timesheetMatchesFilters,
  timesheetReviewFlags,
  unpaidBreakMinutes,
} from "@/lib/workforce/timesheet-review";

function sheet(partial: Partial<Timesheet> = {}): Timesheet {
  return {
    id: "t1",
    orgId: "org_a",
    employeeId: "emp_a",
    workplaceLabel: "Main Floor",
    roleTitle: "Barista",
    timezone: "Australia/Sydney",
    startsAt: "2026-11-03T22:00:00.000Z", // 09:00 AEDT
    endsAt: "2026-11-04T06:00:00.000Z", // 17:00 AEDT
    breaks: [],
    unpaidBreakMinutes: 30,
    status: "submitted",
    revision: 1,
    submittedBy: "usr_a",
    version: 1,
    createdAt: "2026-11-03T22:00:00.000Z",
    updatedAt: "2026-11-04T06:00:00.000Z",
    ...partial,
  };
}

function assignment(partial: Partial<ShiftAssignment> = {}): ShiftAssignment {
  return {
    id: "asg_1",
    orgId: "org_a",
    shiftId: "sh_1",
    employeeId: "emp_a",
    startsAt: "2026-11-03T22:00:00.000Z",
    endsAt: "2026-11-04T06:00:00.000Z",
    status: "confirmed",
    version: 1,
    createdAt: "2026-11-01T00:00:00.000Z",
    updatedAt: "2026-11-01T00:00:00.000Z",
    ...partial,
  };
}

describe("timesheet review query helpers", () => {
  it("parses known filters and drops invalid dates", () => {
    expect(
      parseTimesheetReviewQuery({
        status: "pending",
        from: "2026-11-01",
        to: "not-a-date",
        workplace: " Main Floor ",
        role: "Barista",
        employeeId: "emp_a",
      }),
    ).toEqual({
      status: "pending",
      from: "2026-11-01",
      to: undefined,
      workplace: "Main Floor",
      role: "Barista",
      employeeId: "emp_a",
    });
  });

  it("defaults unknown status to all", () => {
    expect(parseTimesheetReviewQuery({ status: "nope" }).status).toBe("all");
  });

  it("builds hrefs that preserve filters and omit defaults", () => {
    const q = parseTimesheetReviewQuery({
      status: "pending",
      from: "2026-11-01",
      workplace: "Main Floor",
    });
    expect(buildTimesheetReviewHref("/employer/payroll/timesheets", q)).toBe(
      "/employer/payroll/timesheets?status=pending&from=2026-11-01&workplace=Main+Floor",
    );
    expect(buildTimesheetReviewHref("/employer/payroll/timesheets", q, { status: "all" })).toBe(
      "/employer/payroll/timesheets?from=2026-11-01&workplace=Main+Floor",
    );
  });

  it("filters by workplace, role, employee, and work date", () => {
    const t = sheet();
    const base = parseTimesheetReviewQuery({});
    expect(timesheetMatchesFilters(t, { ...base, workplace: "Main Floor" })).toBe(true);
    expect(timesheetMatchesFilters(t, { ...base, workplace: "Other" })).toBe(false);
    expect(timesheetMatchesFilters(t, { ...base, role: "barista" })).toBe(true);
    expect(timesheetMatchesFilters(t, { ...base, employeeId: "emp_b" })).toBe(false);
    expect(timesheetMatchesFilters(t, { ...base, from: "2026-11-04", to: "2026-11-04" })).toBe(true);
    expect(timesheetMatchesFilters(t, { ...base, from: "2026-11-05" })).toBe(false);
    expect(timesheetMatchesFilters(t, { ...base, status: "pending" })).toBe(true);
    expect(timesheetMatchesFilters(t, { ...base, status: "approved" })).toBe(false);
  });
});

describe("scheduled vs actual comparison", () => {
  it("computes unpaid break minutes from explicit field or break rows", () => {
    expect(unpaidBreakMinutes({ unpaidBreakMinutes: 45, breaks: [] })).toBe(45);
    expect(
      unpaidBreakMinutes({
        breaks: [
          { startsAt: "2026-11-04T01:00:00.000Z", endsAt: "2026-11-04T01:30:00.000Z", paid: false },
          { startsAt: "2026-11-04T03:00:00.000Z", endsAt: "2026-11-04T03:10:00.000Z", paid: true },
        ],
      }),
    ).toBe(30);
  });

  it("returns null deltas when no schedule exists", () => {
    const comparison = compareScheduledVsActual({ timesheet: sheet() });
    expect(comparison.hasSchedule).toBe(false);
    expect(comparison.payableHoursVariance).toBeNull();
    expect(comparison.payableHoursActual).toBe(7.5);
    expect(compactVarianceSignal(comparison)).toBeNull();
  });

  it("compares start/end/break and payable-hour variance against assignment", () => {
    const t = sheet({
      startsAt: "2026-11-03T22:10:00.000Z",
      endsAt: "2026-11-04T06:30:00.000Z",
      unpaidBreakMinutes: 30,
    });
    const comparison = compareScheduledVsActual({
      timesheet: t,
      assignment: assignment(),
      shiftBreaks: [
        { startsAt: "2026-11-04T01:00:00.000Z", endsAt: "2026-11-04T01:30:00.000Z", paid: false },
      ],
    });
    expect(comparison.hasSchedule).toBe(true);
    expect(comparison.startDeltaMinutes).toBe(10);
    expect(comparison.endDeltaMinutes).toBe(30);
    expect(comparison.breakDeltaMinutes).toBe(0);
    expect(comparison.payableHoursScheduled).toBe(7.5);
    // 8h20 span − 30 unpaid = 7h50 → +0.33 h vs schedule
    expect(comparison.payableHoursActual).toBeCloseTo(7.833, 2);
    expect(compactVarianceSignal(comparison)).toMatch(/^\+/);
  });

  it("signals on schedule when payable hours match", () => {
    const comparison = compareScheduledVsActual({
      timesheet: sheet(),
      assignment: assignment(),
      shiftBreaks: [
        { startsAt: "2026-11-04T01:00:00.000Z", endsAt: "2026-11-04T01:30:00.000Z", paid: false },
      ],
    });
    expect(compactVarianceSignal(comparison)).toBe("on schedule");
  });
});

describe("bulk approve eligibility and flags", () => {
  it("allows clean submitted sheets within variance tolerance", () => {
    const t = sheet({ assignmentId: "asg_1" });
    const comparison = compareScheduledVsActual({
      timesheet: t,
      assignment: assignment(),
      shiftBreaks: [
        { startsAt: "2026-11-04T01:00:00.000Z", endsAt: "2026-11-04T01:30:00.000Z", paid: false },
      ],
    });
    expect(isBulkApproveEligible({ timesheet: t, comparison })).toBe(true);
    expect(timesheetReviewFlags({ timesheet: t, comparison })).toEqual([]);
  });

  it("blocks unrostered, pending correction, re-review, and large variance", () => {
    expect(
      isBulkApproveEligible({
        timesheet: sheet({ unrostered: true }),
      }),
    ).toBe(false);
    expect(
      isBulkApproveEligible({
        timesheet: sheet(),
        pendingCorrection: true,
      }),
    ).toBe(false);
    expect(
      timesheetReviewFlags({
        timesheet: sheet({
          lastApprovalSnapshot: {
            approvedBy: "usr_m",
            revision: 2,
            startsAt: "2026-11-03T22:00:00.000Z",
            endsAt: "2026-11-04T06:00:00.000Z",
            revokedAt: "2026-11-04T07:00:00.000Z",
          },
        }),
      }),
    ).toContain("needs_re_review");

    const late = sheet({
      startsAt: "2026-11-03T22:00:00.000Z",
      endsAt: "2026-11-04T07:00:00.000Z",
      unpaidBreakMinutes: 30,
    });
    const comparison = compareScheduledVsActual({
      timesheet: late,
      assignment: assignment(),
      shiftBreaks: [
        { startsAt: "2026-11-04T01:00:00.000Z", endsAt: "2026-11-04T01:30:00.000Z", paid: false },
      ],
    });
    expect(Math.abs(comparison.endDeltaMinutes ?? 0)).toBeGreaterThan(CLEAN_VARIANCE_MINUTES);
    expect(isBulkApproveEligible({ timesheet: late, comparison })).toBe(false);
    expect(timesheetReviewFlags({ timesheet: late, comparison })).toContain("schedule_variance");
  });

  it("rejects non-submitted statuses", () => {
    expect(isBulkApproveEligible({ timesheet: sheet({ status: "draft" }) })).toBe(false);
    expect(isBulkApproveEligible({ timesheet: sheet({ status: "approved" }) })).toBe(false);
  });
});

describe("approval and correction display", () => {
  it("surfaces lastApprovalSnapshot as history without granting approved status", () => {
    const display = approvalDisplay(
      sheet({
        status: "submitted",
        lastApprovalSnapshot: {
          approvedBy: "usr_m",
          revision: 3,
          startsAt: "2026-11-03T22:00:00.000Z",
          endsAt: "2026-11-04T06:00:00.000Z",
          revokedAt: "2026-11-04T08:00:00.000Z",
        },
      }),
      { snapshotApprovedBy: "Morgan Lee" },
    );
    expect(display.currentLabel).toBe("Pending approval");
    expect(display.historyLine).toContain("Morgan Lee");
    expect(display.historyLine).toContain("revoked 2026-11-04");
  });

  it("formats correction status and reviewer", () => {
    const pending: AttendanceCorrection = {
      id: "ac_1",
      orgId: "org_a",
      employeeId: "emp_a",
      reason: "Forgot to clock out",
      status: "pending",
      requestedBy: "usr_a",
      createdAt: "2026-11-04T08:00:00.000Z",
      updatedAt: "2026-11-04T08:00:00.000Z",
    };
    expect(correctionDisplay(pending, "Australia/Sydney").statusLabel).toBe("Pending review");

    const reviewed: AttendanceCorrection = {
      ...pending,
      status: "approved",
      reviewedBy: "usr_m",
      reviewReason: "Matches CCTV",
      proposedStartsAt: "2026-11-03T22:00:00.000Z",
      proposedEndsAt: "2026-11-04T06:05:00.000Z",
      updatedAt: "2026-11-04T09:00:00.000Z",
    };
    const d = correctionDisplay(reviewed, "Australia/Sydney", "Morgan Lee");
    expect(d.statusLabel).toBe("Approved");
    expect(d.reviewerLine).toContain("Morgan Lee");
    expect(d.reviewerLine).toContain("Matches CCTV");
    expect(d.proposedRange).toBeTruthy();
  });
});
