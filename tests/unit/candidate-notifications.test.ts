import { describe, expect, it } from "vitest";
import { candidateNotificationSection, notificationKindLabel } from "@/lib/chat/candidate-notifications";

describe("candidateNotificationSection", () => {
  it("uses explicit section when set", () => {
    expect(candidateNotificationSection({ kind: "message", href: "/candidate/employee", section: "job_search" })).toBe("job_search");
  });

  it("puts interviews and invitations in Job Search", () => {
    expect(candidateNotificationSection({ kind: "interview", href: "/candidate/applications" })).toBe("job_search");
    expect(candidateNotificationSection({ kind: "invitation", href: "/candidate/invitations" })).toBe("job_search");
  });

  it("puts shift/roster/payroll/employment in My Job", () => {
    expect(candidateNotificationSection({ kind: "shift", href: "/candidate/employee?view=schedule" })).toBe("my_job");
    expect(candidateNotificationSection({ kind: "roster", href: "/x" })).toBe("my_job");
    expect(candidateNotificationSection({ kind: "payroll", href: "/x" })).toBe("my_job");
    expect(candidateNotificationSection({ kind: "employment", href: "/x" })).toBe("my_job");
  });

  it("infers My Job from employee routes", () => {
    expect(candidateNotificationSection({ kind: "message", href: "/candidate/employee?view=team" })).toBe("my_job");
  });
});

describe("notificationKindLabel", () => {
  it("labels common kinds", () => {
    expect(notificationKindLabel("interview")).toBe("Interview");
    expect(notificationKindLabel("shift")).toBe("Shift");
  });
});
