import { describe, expect, it } from "vitest";
import {
  heldLeaveHours,
  remainingLeaveHours,
  suggestedLeaveHours,
  weekdayCountInclusive,
} from "@/lib/workforce/leave-balance";

describe("leave balance", () => {
  const leave = [
    { kind: "annual", status: "pending", hours: 7.6 },
    { kind: "annual", status: "approved", hours: 15.2 },
    { kind: "annual", status: "declined", hours: 38 },
    { kind: "sick", status: "approved", hours: 7.6 },
    { kind: "unpaid", status: "approved", hours: 20 },
  ];

  it("holds pending and approved hours and ignores declined or unpaid rows", () => {
    expect(heldLeaveHours(leave, "annual")).toBe(22.8);
    expect(heldLeaveHours(leave, "personal")).toBe(7.6);
  });

  it("keeps remaining at zero when the request would pass the assigned hours", () => {
    expect(remainingLeaveHours(40, 22.8)).toBe(17.2);
    expect(remainingLeaveHours(10, 22.8)).toBe(0);
    expect(remainingLeaveHours(undefined, 0)).toBe(0);
  });

  it("suggests hours only from recorded ordinary weekly hours", () => {
    expect(weekdayCountInclusive("2026-12-10", "2026-12-10")).toBe(1);
    expect(weekdayCountInclusive("2026-12-12", "2026-12-13")).toBe(0);
    expect(suggestedLeaveHours("2026-12-10", "2026-12-10", 38)).toBe(7.6);
    expect(suggestedLeaveHours("2026-12-10", "2026-12-10", 0)).toBeNull();
  });
});
