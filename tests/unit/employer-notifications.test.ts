import { describe, expect, it } from "vitest";
import {
  employerNotificationSection,
  isEmployerInboxNotification,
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
