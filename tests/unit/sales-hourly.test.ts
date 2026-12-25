import { describe, expect, it } from "vitest";
import { bucketPayments, salesWeekView, needsFromHours, planFromSales, staffPerHour, typicalWeek, wageBand, wagePercent, weekdayOf } from "@/lib/sales/hourly";

const TZ = "Australia/Melbourne";

describe("sales by hour", () => {
  it("buckets payments into local hours and nets refunds", () => {
    const rows = bucketPayments("L1", [
      { at: "2027-01-04T00:10:00Z", cents: 5000 }, // 11:10 Melbourne (AEDT)
      { at: "2027-01-04T00:50:00Z", cents: 2500 },
      { at: "2027-01-04T01:05:00Z", cents: 1000 },
      { at: "2027-01-04T00:55:00Z", cents: -500 },
    ], TZ);
    expect(rows).toEqual([
      { locationId: "L1", date: "2027-01-04", hour: 11, cents: 7000, count: 2 },
      { locationId: "L1", date: "2027-01-04", hour: 12, cents: 1000, count: 1 },
    ]);
    expect(weekdayOf("2027-01-04")).toBe("mon");
  });

  it("averages a typical week only over weeks with sales", () => {
    const rows = [
      { locationId: "L", date: "2027-01-02", hour: 13, cents: 40000, count: 10 }, // Sat, week of 28 Dec
      { locationId: "L", date: "2026-12-26", hour: 13, cents: 20000, count: 5 }, // Sat, week of 21 Dec
    ];
    const p = typicalWeek(rows, "2027-01-04", 6);
    expect(p.weeksUsed).toBe(2);
    expect(p.cents.sat[13]).toBe(30000);
    expect(p.cents.mon[13]).toBe(0);
  });

  it("turns sales into people per hour and need blocks", () => {
    const p = typicalWeek([{ locationId: "L", date: "2027-01-02", hour: 13, cents: 40000, count: 1 }, { locationId: "L", date: "2027-01-02", hour: 10, cents: 5000, count: 1 }], "2027-01-04", 1);
    const per = staffPerHour(p, { salesPerStaffHourCents: 15000, minStaff: 1 }, (d) => (d === "sat" ? { open: 600, close: 1020 } : null));
    expect(per.sat.slice(10, 17)).toEqual([1, 1, 1, 3, 1, 1, 1]);
    expect(needsFromHours(per.sat)).toEqual([
      { start: 600, end: 780, people: 1 },
      { start: 780, end: 840, people: 3 },
      { start: 840, end: 1020, people: 1 },
    ]);
    const plan = planFromSales(null, p, { salesPerStaffHourCents: 15000, minStaff: 1 });
    expect(plan.days.sat.open).toBe(600);
    expect(plan.days.sat.close).toBe(840);
    expect(plan.days.mon.open).toBeNull();
  });

  it("reports wages as a share of sales", () => {
    expect(wagePercent(180000, 1000000)).toBe(18);
    expect(wagePercent(1, 0)).toBeNull();
    expect(wageBand(18)).toBe("healthy");
    expect(wageBand(30)).toBe("high");
  });
});

describe("sales week view", () => {
  it("uses actuals for past days and the typical week for the rest", () => {
    const rows = [
      { locationId: "L", date: "2027-01-02", hour: 13, cents: 30000, count: 1 }, // last Sat
      { locationId: "L", date: "2027-01-04", hour: 12, cents: 10000, count: 1 }, // this Mon
    ];
    const v = salesWeekView(rows, "2027-01-04", "2027-01-05", { salesPerStaffHourCents: 15000, minStaff: 1 });
    expect(v.actualCents).toBe(10000);
    expect(v.lastWeekCents).toBe(30000);
    expect(v.days[5]!.typicalCents).toBe(30000);
    expect(v.forecastCents).toBe(40000);
    expect(v.busiest).toEqual({ weekday: "sat", hour: 13, cents: 30000 });
  });
});
