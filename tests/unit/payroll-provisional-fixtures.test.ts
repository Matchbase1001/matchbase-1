/**
 * Provisional fixture expectations — labeled as such.
 * Numbers match docs/payroll-validation/FIXTURES.md (hand-derived from pack constants).
 * Passing these tests is NOT Fair Work / award compliance.
 */

import { describe, expect, it } from "vitest";
import { calculatePayWithPack, UnsupportedPayrollCase } from "@/lib/payroll/calc";
import { RETAIL_PROVISIONAL_V1 } from "@/lib/payroll/rule-packs/retail-provisional-v1";
import { HOSPITALITY_PROVISIONAL_V1 } from "@/lib/payroll/rule-packs/hospitality-provisional-v1";
import { zonedTimeToUtc } from "@/lib/workforce/intervals";
import { hm } from "@/lib/domain/time";

const TZ = "Australia/Sydney";

describe("provisional fixtures (pending Fair Work verification — not award compliance)", () => {
  it("provisional expectation R1: retail casual Saturday 5h matches hand-calculated FIXTURES.md", () => {
    // Saturday 2026-10-24 09:00–14:00 Sydney, 0 break → 300 minutes
    const startsAt = zonedTimeToUtc("2026-10-24", hm(9), TZ).toISOString();
    const endsAt = zonedTimeToUtc("2026-10-24", hm(14), TZ).toISOString();
    const r = calculatePayWithPack(
      [{ startsAt, endsAt, unpaidBreakMinutes: 0, timezone: TZ }],
      RETAIL_PROVISIONAL_V1,
      { employmentCategory: "casual", hourlyRateCents: RETAIL_PROVISIONAL_V1.baseHourlyCents },
    );
    expect(r.payableMinutes).toBe(300);
    expect(r.grossCents).toBe(20_706);
    expect(r.taxCents).toBe(3_106);
    expect(r.superCents).toBe(2_485);
    expect(r.netCents).toBe(17_600);
    expect(r.forcesSynthetic).toBe(true);
  });

  it("provisional expectation H1: hospitality part-time weekday 7.5h matches hand-calculated FIXTURES.md", () => {
    // Monday 2026-10-26 09:00–17:00, 30 unpaid → 450 minutes
    const startsAt = zonedTimeToUtc("2026-10-26", hm(9), TZ).toISOString();
    const endsAt = zonedTimeToUtc("2026-10-26", hm(17), TZ).toISOString();
    const r = calculatePayWithPack(
      [{ startsAt, endsAt, unpaidBreakMinutes: 30, timezone: TZ }],
      HOSPITALITY_PROVISIONAL_V1,
      { employmentCategory: "part_time", hourlyRateCents: HOSPITALITY_PROVISIONAL_V1.baseHourlyCents },
    );
    expect(r.payableMinutes).toBe(450);
    expect(r.grossCents).toBe(19_125);
    expect(r.taxCents).toBe(2_869);
    expect(r.superCents).toBe(2_295);
    expect(r.netCents).toBe(16_256);
    expect(r.forcesSynthetic).toBe(true);
  });

  it("provisional expectation S1: salaried weekly (no forced clocking) matches FIXTURES.md", () => {
    const r = calculatePayWithPack([], RETAIL_PROVISIONAL_V1, {
      employmentCategory: "salaried_weekly",
      payFrequency: "weekly",
      periodStart: "2026-11-02",
      periodEnd: "2026-11-08",
    });
    expect(r.grossCents).toBe(100_700);
    expect(r.taxCents).toBe(15_105);
    expect(r.superCents).toBe(12_084);
    expect(r.netCents).toBe(85_595);
    expect(r.payableMinutes).toBe(0);
  });

  it("provisional: rejects termination final-pay complexities beyond leave stub", () => {
    expect(() =>
      calculatePayWithPack([], RETAIL_PROVISIONAL_V1, {
        employmentCategory: "full_time",
        terminationFinalPay: true,
        unusedLeaveEstimateCents: 5000,
      }),
    ).toThrow(UnsupportedPayrollCase);
  });

  it("provisional: rejects cross-border and multi-pack backpay without snapshot", () => {
    expect(() =>
      calculatePayWithPack([], RETAIL_PROVISIONAL_V1, { employmentCategory: "casual", crossBorderWork: true }),
    ).toThrow(/Cross-border/);
    expect(() =>
      calculatePayWithPack([], RETAIL_PROVISIONAL_V1, {
        employmentCategory: "casual",
        backpaySpansPackVersionsWithoutSnapshot: true,
      }),
    ).toThrow(/Backpay spanning/);
  });
});
