import { describe, expect, it } from "vitest";
import { calculateSalaryForPeriod, fullPeriodSalaryCents } from "@/lib/payroll/salary-period";
import { calculatePayWithPack, UnsupportedPayrollCase, SYNTHETIC_RULE_PACK } from "@/lib/payroll/calc";

describe("salary period amounts", () => {
  it("weekly full period equals weekly cents", () => {
    expect(fullPeriodSalaryCents(150_000, "weekly")).toBe(150_000);
    const r = calculateSalaryForPeriod({
      weeklyCents: 150_000,
      frequency: "weekly",
      periodStart: "2026-11-03",
      periodEnd: "2026-11-09",
    });
    expect(r.amountCents).toBe(150_000);
    expect(r.payableDays).toBe(7);
  });

  it("fortnightly is 2× weekly for a 14-day period", () => {
    const r = calculateSalaryForPeriod({
      weeklyCents: 100_000,
      frequency: "fortnightly",
      periodStart: "2026-11-03",
      periodEnd: "2026-11-16",
    });
    expect(r.amountCents).toBe(200_000);
  });

  it("monthly uses 52/12 weeks", () => {
    expect(fullPeriodSalaryCents(12_000, "monthly")).toBe(Math.round((12_000 * 52) / 12));
    const r = calculateSalaryForPeriod({
      weeklyCents: 12_000,
      frequency: "monthly",
      periodStart: "2026-11-01",
      periodEnd: "2026-11-30",
    });
    expect(r.amountCents).toBe(Math.round((12_000 * 52) / 12));
  });

  it("prorates partial period after commencement", () => {
    const r = calculateSalaryForPeriod({
      weeklyCents: 140_000,
      frequency: "weekly",
      periodStart: "2026-11-03",
      periodEnd: "2026-11-09",
      commenceDate: "2026-11-06",
    });
    // 4 payable days (6,7,8,9) of 7
    expect(r.payableDays).toBe(4);
    expect(r.amountCents).toBe(Math.round((140_000 * 4) / 7));
  });

  it("rejects weekly period that is not 7 days", () => {
    expect(() =>
      calculateSalaryForPeriod({
        weeklyCents: 100_000,
        frequency: "weekly",
        periodStart: "2026-11-03",
        periodEnd: "2026-11-10",
      }),
    ).toThrow(/exactly 7/);
  });

  it("calculatePayWithPack uses period salary and rejects salary_and_overtime", () => {
    const calc = calculatePayWithPack([], SYNTHETIC_RULE_PACK, {
      employmentCategory: "salaried_weekly",
      salaryCentsWeekly: 150_000,
      payFrequency: "weekly",
      periodStart: "2026-11-03",
      periodEnd: "2026-11-09",
    });
    expect(calc.grossCents).toBe(150_000);

    expect(() =>
      calculatePayWithPack([], SYNTHETIC_RULE_PACK, {
        employmentCategory: "salaried_weekly",
        salaryCentsWeekly: 150_000,
        payFrequency: "weekly",
        periodStart: "2026-11-03",
        periodEnd: "2026-11-09",
        salaryAndOvertimeRequested: true,
      }),
    ).toThrow(UnsupportedPayrollCase);
  });
});
