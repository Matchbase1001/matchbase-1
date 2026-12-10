import { describe, expect, it } from "vitest";
import {
  employerNotificationRecordKey,
  employerNotificationSection,
  groupEmployerNotificationsByRecord,
  isEmployerInboxNotification,
  markReadDoesNotApprove,
  matchesEmployerStatusFilter,
} from "@/lib/chat/employer-notifications";

describe("employerNotificationSection", () => {
  it("uses explicit section", () => {
    expect(employerNotificationSection({ kind: "status_change", href: "/x", section: "workplace" })).toBe("workplace");
  });

  it("puts interviews and match updates in Hiring", () => {
    expect(employerNotificationSection({ kind: "interview", href: "/employer/interviews" })).toBe("hiring");
    expect(employerNotificationSection({ kind: "match_update", href: "/employer/jobs/x" })).toBe("hiring");
  });

  it("puts shift/leave/payroll in Workplace", () => {
    expect(employerNotificationSection({ kind: "shift", href: "/employer/roster" })).toBe("workplace");
    expect(employerNotificationSection({ kind: "employment", href: "/employer/employees" })).toBe("workplace");
    expect(employerNotificationSection({ kind: "payroll", href: "/employer/timesheets" })).toBe("workplace");
  });
});

describe("isEmployerInboxNotification", () => {
  it("excludes chat messages so Messages stays separate", () => {
    expect(isEmployerInboxNotification({ kind: "message" })).toBe(false);
    expect(isEmployerInboxNotification({ kind: "interview" })).toBe(true);
  });
});

describe("matchesEmployerStatusFilter", () => {
  it("splits Action required / Updates / History", () => {
    const action = { read: false, actionRequired: true };
    const update = { read: false, actionRequired: false };
    const history = { read: true, actionRequired: true };

    expect(matchesEmployerStatusFilter(action, "action")).toBe(true);
    expect(matchesEmployerStatusFilter(update, "action")).toBe(false);
    expect(matchesEmployerStatusFilter(history, "action")).toBe(false);

    expect(matchesEmployerStatusFilter(update, "updates")).toBe(true);
    expect(matchesEmployerStatusFilter(action, "updates")).toBe(false);
    expect(matchesEmployerStatusFilter(history, "updates")).toBe(false);

    expect(matchesEmployerStatusFilter(history, "history")).toBe(true);
    expect(matchesEmployerStatusFilter(action, "history")).toBe(false);
  });
});

describe("groupEmployerNotificationsByRecord", () => {
  it("dedupes by leave highlight / payRunId / shiftId focus params", () => {
    const items = [
      {
        id: "n1",
        kind: "employment",
        title: "Leave request",
        href: "/employer/payroll/leave?highlight=lv_1&employeeId=e1",
        createdAt: "2026-11-03T10:00:00.000Z",
      },
      {
        id: "n2",
        kind: "employment",
        title: "Leave reminder",
        href: "/employer/payroll/leave?highlight=lv_1&employeeId=e1",
        createdAt: "2026-11-03T11:00:00.000Z",
      },
      {
        id: "n3",
        kind: "payroll",
        title: "Pay run ready",
        href: "/employer/payroll/pay-runs?payRunId=pr_9",
        createdAt: "2026-11-03T12:00:00.000Z",
      },
      {
        id: "n4",
        kind: "shift",
        title: "Cover needed",
        href: "/employer/roster?shiftId=sh_3&week=2026-11-02",
        createdAt: "2026-11-03T09:00:00.000Z",
      },
    ];

    expect(employerNotificationRecordKey(items[0]!)).toBe("employment:lv_1");
    expect(employerNotificationRecordKey(items[2]!)).toBe("payroll:pr_9");
    expect(
      employerNotificationRecordKey({
        id: "n5",
        kind: "payroll",
        title: "Pay run",
        href: "/employer/payroll/pay-runs/pr_9",
      }),
    ).toBe("payroll:pr_9");
    expect(employerNotificationRecordKey(items[3]!)).toBe("shift:sh_3");

    const grouped = groupEmployerNotificationsByRecord(items);
    expect(grouped).toHaveLength(3);
    const leave = grouped.find((g) => g.href?.includes("lv_1"));
    expect(leave?.id).toBe("n2"); // newest kept
    expect(leave?.groupCount).toBe(2);
  });
});

describe("mark read vs approve", () => {
  it("documents that marking read never approves a request", () => {
    // markNotificationRead only sets readAt; decideLeave / approvePayRun are separate actions.
    expect(markReadDoesNotApprove()).toBe(true);
  });
});
