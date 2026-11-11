import { describe, expect, it } from "vitest";
import { availabilityHoursLabel, availabilityWeekSummary } from "@/components/availability/presentation";
import { emptyAvailability, hm } from "@/lib/domain/time";

describe("availability presentation", () => {
  it("labels a flexible finish without inventing an end time", () => {
    expect(availabilityHoursLabel({ status: "available", blocks: [{ start: hm(9), end: null }] })).toBe("9 AM – Flexible finish");
    expect(availabilityHoursLabel({ status: "available", blocks: [{ start: 0, end: 1440 }] })).toBe("All day");
    expect(availabilityHoursLabel({ status: "unavailable", blocks: [] })).toBe("—");
  });

  it("counts days and does not total hours", () => {
    const week = emptyAvailability("Australia/Sydney");
    week.days.mon = { status: "unavailable", blocks: [] };
    week.days.tue = { status: "available", blocks: [{ start: hm(9), end: hm(17) }] };
    week.days.wed = { status: "available", blocks: [{ start: hm(9), end: null }] };
    const summary = availabilityWeekSummary(week);
    expect(summary).toMatchObject({ available: 2, unavailable: 1, unknown: 4 });
    expect(summary.text).toBe("2 available · 1 not available · 4 not confirmed");
    expect(summary.text).not.toMatch(/hour/i);
  });
});
