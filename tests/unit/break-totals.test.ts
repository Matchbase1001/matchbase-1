import { describe, expect, it } from "vitest";
import { breakTotals, formatBreakTotals, hoursLabel } from "@/lib/workforce/break-totals";

const at = (hhmm: string) => `2027-02-04T${hhmm}:00.000Z`;

describe("daily break totals", () => {
  it("10am–5pm retail: 30 min unpaid, 20 min paid, 6h 30m paid hours", () => {
    const t = breakTotals(
      [
        { startsAt: at("12:00"), endsAt: at("12:10"), paid: true },
        { startsAt: at("13:15"), endsAt: at("13:45"), paid: false },
        { startsAt: at("15:15"), endsAt: at("15:25"), paid: true },
      ],
      at("10:00"),
      at("17:00"),
    );
    expect(t).toEqual({ paidBreakMinutes: 20, unpaidBreakMinutes: 30, spanMinutes: 420, paidWorkMinutes: 390 });
    expect(formatBreakTotals(t)).toBe("30 min unpaid break · 20 min paid break · 6h 30m paid hours");
  });

  it("no breaks keeps the full span paid", () => {
    expect(formatBreakTotals(breakTotals([], at("10:00"), at("13:00")))).toBe("No break · 3h paid hours");
  });

  it("formats hours", () => {
    expect(hoursLabel(45)).toBe("45m");
    expect(hoursLabel(480)).toBe("8h");
  });
});
