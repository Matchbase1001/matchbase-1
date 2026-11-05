import { describe, expect, it } from "vitest";
import { emptyAvailability } from "@/lib/domain/time";
import { zonedTimeToUtc } from "@/lib/workforce/intervals";
import {
  formatUnavailableWindow,
  placementConflict,
  retimedInterval,
  unavailabilityConflict,
  unavailableWindowsOnDate,
} from "@/lib/workforce/schedule-placement";

const tz = "Australia/Sydney";
const at = (date: string, hour: number, minute = 0) => zonedTimeToUtc(date, hour * 60 + minute, tz).toISOString();

describe("schedule unavailability", () => {
  it("shows a full day as Unavailable all day and blocks any shift", () => {
    const av = emptyAvailability(tz);
    av.days.tue = { status: "unavailable", blocks: [] };
    const windows = unavailableWindowsOnDate(av, "2026-11-03");
    expect(windows).toEqual([{ start: 0, end: 1440 }]);
    expect(formatUnavailableWindow(windows[0]!)).toBe("All day");
    expect(
      unavailabilityConflict({
        employeeName: "Olivia Nguyen",
        availability: av,
        startsAt: at("2026-11-03", 9),
        endsAt: at("2026-11-03", 17),
        timeZone: tz,
      }),
    ).toBe("Olivia is unavailable on Tuesday all day.");
  });

  it("allows a shift outside a partial unavailable period and blocks one that overlaps it", () => {
    const av = emptyAvailability(tz);
    av.days.tue = { status: "available", blocks: [{ start: 0, end: 1440 }] };
    av.exceptions.push({
      date: "2026-11-03",
      note: "Appointment",
      kind: "unavailable",
      startsAtMinutes: 14 * 60,
      endsAtMinutes: 18 * 60,
    });
    const windows = unavailableWindowsOnDate(av, "2026-11-03");
    expect(formatUnavailableWindow(windows[0]!)).toBe("14:00 – 18:00");
    expect(
      unavailabilityConflict({
        employeeName: "Olivia Nguyen",
        availability: av,
        startsAt: at("2026-11-03", 9),
        endsAt: at("2026-11-03", 13),
        timeZone: tz,
      }),
    ).toBeNull();
    expect(
      unavailabilityConflict({
        employeeName: "Olivia Nguyen",
        availability: av,
        startsAt: at("2026-11-03", 15),
        endsAt: at("2026-11-03", 16),
        timeZone: tz,
      }),
    ).toBe("Olivia is unavailable on Tuesday from 14:00–18:00.");
  });

  it("lists every gap when several unavailable periods fall on one day", () => {
    const av = emptyAvailability(tz);
    av.days.tue = { status: "available", blocks: [{ start: 0, end: 1440 }] };
    av.exceptions.push(
      { date: "2026-11-03", note: "Morning", kind: "unavailable", startsAtMinutes: 9 * 60, endsAtMinutes: 11 * 60 },
      { date: "2026-11-03", note: "Afternoon", kind: "unavailable", startsAtMinutes: 14 * 60, endsAtMinutes: 16 * 60 },
    );
    expect(unavailableWindowsOnDate(av, "2026-11-03").map(formatUnavailableWindow)).toEqual(["09:00 – 11:00", "14:00 – 16:00"]);
    expect(
      placementConflict({
        employeeName: "Olivia Nguyen",
        availability: av,
        startsAt: at("2026-11-03", 12),
        endsAt: at("2026-11-03", 13),
        timeZone: tz,
        others: [],
      }),
    ).toBeNull();
  });

  it("does not treat an unknown day as unavailable", () => {
    const av = emptyAvailability(tz);
    expect(unavailableWindowsOnDate(av, "2026-11-03")).toEqual([]);
    expect(
      unavailabilityConflict({
        employeeName: "Olivia Nguyen",
        availability: av,
        startsAt: at("2026-11-03", 9),
        endsAt: at("2026-11-03", 17),
        timeZone: tz,
      }),
    ).toBeNull();
  });

  it("blocks an overnight shift on the day it crosses into", () => {
    const av = emptyAvailability(tz);
    av.days.tue = { status: "unavailable", blocks: [] };
    expect(
      unavailabilityConflict({
        employeeName: "Olivia Nguyen",
        availability: av,
        startsAt: at("2026-11-02", 22),
        endsAt: at("2026-11-03", 6),
        timeZone: tz,
      }),
    ).toBe("Olivia is unavailable on Tuesday all day.");
  });

  it("keeps clock times, including an overnight finish, when the shift moves to another date", () => {
    const next = retimedInterval(at("2026-11-02", 22), at("2026-11-03", 6), "2026-11-04", tz);
    expect(next.startsAt).toBe(at("2026-11-04", 22));
    expect(next.endsAt).toBe(at("2026-11-05", 6));
  });

  it("rejects a move that overlaps another shift and allows one that does not", () => {
    const av = emptyAvailability(tz);
    const blocked = placementConflict({
      employeeName: "Olivia Nguyen",
      availability: av,
      startsAt: at("2026-11-03", 9),
      endsAt: at("2026-11-03", 17),
      timeZone: tz,
      others: [{ startsAt: at("2026-11-03", 16), endsAt: at("2026-11-03", 20) }],
    });
    expect(blocked).toBe("Olivia already has a shift at that time.");
    expect(
      placementConflict({
        employeeName: "Olivia Nguyen",
        availability: av,
        startsAt: at("2026-11-03", 9),
        endsAt: at("2026-11-03", 12),
        timeZone: tz,
        others: [{ startsAt: at("2026-11-03", 13), endsAt: at("2026-11-03", 17) }],
      }),
    ).toBeNull();
  });
});
