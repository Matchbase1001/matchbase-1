import { describe, expect, it } from "vitest";
import type { PayRun, PaySchedule } from "@/lib/domain/workforce";
import { buildPayRunPicker, calendarPayPeriod, financialYearsAround, periodContaining, periodFromPayment, suggestedPayPeriod } from "@/lib/payroll/pay-period";

const weekly: PaySchedule = {
  id: "sch",
  orgId: "org",
  label: "Weekly",
  frequency: "weekly",
  payDay: "Friday",
};

function finalised(payDate: string): PayRun {
  return { payScheduleId: "sch", payDate, status: "finalised" } as PayRun;
}

describe("pay period calendar", () => {
  it("derives the weekly period that ends four days before payday", () => {
    expect(periodFromPayment("weekly", "2026-12-11")).toEqual({ start: "2026-12-01", end: "2026-12-07" });
    expect(periodFromPayment("fortnightly", "2026-12-11")).toEqual({ start: "2026-11-24", end: "2026-12-07" });
  });

  it("uses the next payday when nothing has been finalised", () => {
    const period = calendarPayPeriod(weekly, [], "2026-12-09");
    expect(period).toEqual({ start: "2026-12-01", end: "2026-12-07", payDate: "2026-12-11" });
  });

  it("steps a week forward from the last finalised payday", () => {
    const period = calendarPayPeriod(weekly, [finalised("2026-12-04")], "2026-12-09");
    expect(period).toEqual({ start: "2026-12-01", end: "2026-12-07", payDate: "2026-12-11" });
  });

  it("suggests the oldest period that still has approved hours", () => {
    const anchor = calendarPayPeriod(weekly, [], "2026-12-09")!;
    expect(periodContaining(weekly, anchor, "2026-11-03")).toEqual({
      start: "2026-11-03",
      end: "2026-11-09",
      payDate: "2026-11-13",
    });
    const suggested = suggestedPayPeriod(
      weekly,
      [],
      [
        {
          startsAt: "2026-11-03T01:00:00.000Z",
          timezone: "Australia/Sydney",
          status: "approved",
        },
        {
          startsAt: "2026-12-02T01:00:00.000Z",
          timezone: "Australia/Sydney",
          status: "approved",
        },
      ],
      "Australia/Sydney",
      "2026-12-09",
    );
    expect(suggested).toEqual({ start: "2026-11-03", end: "2026-11-09", payDate: "2026-11-13" });
  });

  it("uses the Monday–Sunday week when no pay frequency is saved", () => {
    const suggested = suggestedPayPeriod(
      undefined,
      [],
      [
        {
          startsAt: "2026-11-02T01:00:00.000Z",
          timezone: "Australia/Sydney",
          status: "approved",
        },
      ],
      "Australia/Sydney",
      "2026-12-09",
    );
    expect(suggested).toEqual({ start: "2026-11-02", end: "2026-11-08", payDate: "2026-11-13" });
  });

  it("repeats a saved calendar from its first period and payment date", () => {
    const saved: PaySchedule = {
      ...weekly,
      payDay: "Friday",
      periodAnchor: "2026-12-07",
      paymentAnchor: "2026-12-11",
    };
    expect(calendarPayPeriod(saved, [], "2026-12-09")).toEqual({
      start: "2026-12-07",
      end: "2026-12-13",
      payDate: "2026-12-11",
    });
    const older: PaySchedule = { ...saved, periodAnchor: "2026-11-02", paymentAnchor: "2026-11-06" };
    expect(calendarPayPeriod(older, [], "2026-12-09")).toEqual({
      start: "2026-12-07",
      end: "2026-12-13",
      payDate: "2026-12-11",
    });
    const monthly: PaySchedule = {
      ...weekly,
      frequency: "monthly",
      periodAnchor: "2026-12-01",
      paymentAnchor: "2027-01-05",
    };
    expect(calendarPayPeriod(monthly, [], "2026-12-09")).toEqual({
      start: "2026-12-01",
      end: "2026-12-31",
      payDate: "2027-01-05",
    });
    const anchor = calendarPayPeriod(saved, [], "2026-12-09")!;
    expect(periodContaining(saved, anchor, "2026-12-20")).toEqual({
      start: "2026-12-14",
      end: "2026-12-20",
      payDate: "2026-12-18",
    });
  });

  it("skips hours already reserved or consumed", () => {
    const suggested = suggestedPayPeriod(
      weekly,
      [],
      [
        {
          startsAt: "2026-11-03T01:00:00.000Z",
          timezone: "Australia/Sydney",
          status: "approved",
          consumedByPayRunId: "pay_old",
        },
      ],
      "Australia/Sydney",
      "2026-12-09",
    );
    expect(suggested).toEqual({ start: "2026-12-01", end: "2026-12-07", payDate: "2026-12-11" });
  });

  it("offers the next regular period and every week in a financial year", () => {
    expect(financialYearsAround("2026-12-09").map((year) => year.label)).toEqual(["2025/26", "2026/27", "2027/28"]);
    const picker = buildPayRunPicker(
      [{ ...weekly, id: "mel", label: "Melbourne" }],
      [],
      [
        {
          startsAt: "2026-11-03T01:00:00.000Z",
          timezone: "Australia/Sydney",
          status: "approved",
        },
      ],
      "Australia/Sydney",
      "2026-12-09",
    );
    expect(picker.regular.map((period) => period.label)).toEqual(["Weekly Melbourne - Week ending 09 Nov 2026"]);
    const currentYear = picker.periods.filter((period) => period.yearId === "2026");
    expect(currentYear.some((period) => period.label === "Week ending 09 Nov 2026")).toBe(true);
    expect(currentYear.every((period) => period.end >= "2026-07-01" && period.end <= "2027-06-30")).toBe(true);
  });
});
