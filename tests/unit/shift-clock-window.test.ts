import { describe, expect, it } from "vitest";
import { SHIFT_CLOCK_LEAD_MS, activityDayKey, calendarDayLabel, shiftClockGate } from "@/lib/workforce/shift-clock-window";

const start = "2026-12-07T22:00:00.000Z";
const end = "2026-12-08T06:00:00.000Z";
const shift = { startsAt: start, endsAt: end };

describe("shiftClockGate", () => {
  it("says there is no shift when nothing is rostered", () => {
    expect(shiftClockGate(Date.parse(start), null, false)).toBe("no_shift");
  });

  it("stays closed until 15 minutes before the shift", () => {
    expect(shiftClockGate(Date.parse(start) - SHIFT_CLOCK_LEAD_MS - 1, shift, false)).toBe("too_far");
    expect(shiftClockGate(Date.parse(start) - SHIFT_CLOCK_LEAD_MS, shift, false)).toBe("open");
  });

  it("stays open through the shift and closes after it ends", () => {
    expect(shiftClockGate(Date.parse(start) + 60_000, shift, false)).toBe("open");
    expect(shiftClockGate(Date.parse(end), shift, false)).toBe("open");
    expect(shiftClockGate(Date.parse(end) + 1, shift, false)).toBe("too_far");
  });

  it("lets an open session clock out after the shift, and stays closed with no roster", () => {
    expect(shiftClockGate(Date.parse(end) + 60_000, shift, true)).toBe("open");
    expect(shiftClockGate(Date.parse(start) - 60 * 60_000, shift, true)).toBe("too_far");
    expect(shiftClockGate(Date.parse(start), null, true)).toBe("no_shift");
  });
});

describe("activity days", () => {
  it("labels a calendar day with the weekday", () => {
    expect(calendarDayLabel("2026-12-05")).toBe("05/12/2026 (Saturday)");
  });

  it("keeps a punch on the shift day when the device time is later", () => {
    const day = activityDayKey(
      { deviceAt: "2026-12-05T14:00:00.000Z", assignmentId: "asn_1" },
      [{ id: "asn_1", startsAt: "2026-12-05T00:00:00.000Z" }],
      "Australia/Sydney",
    );
    expect(day).toBe("2026-12-05");
  });
});
