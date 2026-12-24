import { describe, expect, it } from "vitest";
import { buildAutoRoster, emptyStaffingPlan, freeWindows, sanitizeStaffingPlan, type AutoRosterPerson, type StaffingPlan } from "@/lib/workforce/auto-roster";
import { retailSpanBreak } from "@/lib/workforce/industry-awards";

const TZ = "Australia/Melbourne";
const WEEK = "2027-02-01"; // Monday
const h = (x: number) => x * 60;
const unpaid = (span: number) => retailSpanBreak(span, 30).unpaidMinutes;

function plan(build: (p: StaffingPlan) => void): StaffingPlan {
  const p = emptyStaffingPlan();
  build(p);
  return p;
}

const person = (id: string, extra: Partial<AutoRosterPerson> = {}): AutoRosterPerson => ({
  id,
  name: id,
  status: "active",
  startDate: "2026-01-01",
  workplaceIds: ["wp1"],
  ...extra,
});

describe("auto-roster", () => {
  it("covers Monday 11–3 × 2 and 2–5 × 3", () => {
    const p = plan((x) => {
      x.days.mon = { open: h(10), close: h(18), needs: [{ start: h(11), end: h(15), people: 2 }, { start: h(14), end: h(17), people: 3 }] };
    });
    const r = buildAutoRoster({ plan: p, weekMonday: WEEK, timeZone: TZ, workplaceId: "wp1", people: ["A", "B", "C", "D"].map((n) => person(n)), existing: [], unpaidMinutesFor: unpaid });
    expect(r.uncovered).toEqual([]);
    // Every 15-minute slot has enough people.
    for (let m = h(11); m < h(17); m += 15) {
      const on = r.shifts.filter((s) => s.startMinutes <= m && s.endMinutes > m).length;
      expect(on).toBeGreaterThanOrEqual(m < h(14) ? 2 : 3);
    }
    for (const s of r.shifts) {
      expect(s.spanMinutes).toBeGreaterThanOrEqual(180);
      expect(s.spanMinutes).toBeLessThanOrEqual(480);
    }
    expect(r.shifts).toHaveLength(3);
  });

  it("gives hours first to the person furthest below their minimum", () => {
    const p = plan((x) => {
      for (const d of ["mon", "tue", "wed", "thu", "fri"] as const) x.days[d] = { open: h(9), close: h(17), needs: [{ start: h(9), end: h(17), people: 1 }] };
    });
    const r = buildAutoRoster({
      plan: p,
      weekMonday: WEEK,
      timeZone: TZ,
      workplaceId: "wp1",
      people: [person("Casual"), person("FullTime", { minWeeklyHours: 38 }), person("PartTime", { minWeeklyHours: 20 })],
      existing: [],
      unpaidMinutesFor: unpaid,
    });
    // Not enough hours for both minimums: hours go to whoever is furthest below, casual gets none.
    expect(r.shifts.some((s) => s.name === "Casual")).toBe(false);
    expect(r.shifts.filter((s) => s.name === "FullTime")).toHaveLength(4);
    expect(r.shifts.filter((s) => s.name === "PartTime")).toHaveLength(1);
    const ft = r.people.find((x) => x.id === "FullTime")!;
    expect(ft.addedPaidMinutes).toBe(4 * 450);
    expect(ft.shortMinutes).toBe(38 * 60 - 4 * 450);
    expect(r.people.find((x) => x.id === "PartTime")!.shortMinutes).toBe(20 * 60 - 450);
  });

  it("a full-timer gets the whole week when there is no competition", () => {
    const p = plan((x) => {
      for (const d of ["mon", "tue", "wed", "thu", "fri"] as const) x.days[d] = { open: h(9), close: h(17), needs: [{ start: h(9), end: h(17), people: 1 }] };
    });
    const r = buildAutoRoster({ plan: p, weekMonday: WEEK, timeZone: TZ, workplaceId: "wp1", people: [person("Casual"), person("FullTime", { minWeeklyHours: 38 })], existing: [], unpaidMinutesFor: unpaid });
    expect(r.shifts.every((s) => s.name === "FullTime")).toBe(true);
    // Five 8h days less a 30 min meal = 37.5 paid hours: 30 min short of 38, reported rather than invented.
    expect(r.people.find((x) => x.id === "FullTime")!.shortMinutes).toBe(30);
  });

  it("respects a weekly maximum, whole-day and part-day unavailability, and leave", () => {
    const p = plan((x) => {
      x.days.mon = { open: h(9), close: h(17), needs: [{ start: h(9), end: h(17), people: 1 }] };
      x.days.tue = { open: h(9), close: h(17), needs: [{ start: h(9), end: h(17), people: 1 }] };
    });
    const blocked = person("Blocked", {
      minWeeklyHours: 38,
      availability: {
        timezone: TZ,
        days: {} as never,
        confirmations: [],
        exceptions: [
          { date: "2027-02-01", note: "", kind: "unavailable" },
          { date: "2027-02-02", note: "", kind: "unavailable", startsAtMinutes: h(9), endsAtMinutes: h(13) },
        ],
      },
    });
    const capped = person("Capped", { maxWeeklyHours: 4 });
    const r = buildAutoRoster({ plan: p, weekMonday: WEEK, timeZone: TZ, workplaceId: "wp1", people: [blocked, capped], existing: [], unpaidMinutesFor: unpaid });
    expect(r.shifts.some((s) => s.name === "Blocked" && s.date === "2027-02-01")).toBe(false);
    const tue = r.shifts.filter((s) => s.name === "Blocked" && s.date === "2027-02-02");
    expect(tue.every((s) => s.startMinutes >= h(13))).toBe(true);
    const cappedPaid = r.shifts.filter((s) => s.name === "Capped").reduce((t, s) => t + s.paidMinutes, 0);
    expect(cappedPaid).toBeLessThanOrEqual(240);
    expect(r.uncovered.length).toBeGreaterThan(0);
  });

  it("weekly unavailable day and approved leave remove the day", () => {
    const base = person("X", {
      availability: { timezone: TZ, days: { mon: { status: "unavailable", blocks: [] } } as never, confirmations: [], exceptions: [] },
      leave: [{ startsAt: "2027-02-02T00:00:00+11:00", endsAt: "2027-02-03T00:00:00+11:00", status: "approved" }],
    });
    expect(freeWindows(base, "2027-02-01", "mon", h(9), h(17), TZ)).toEqual([]);
    expect(freeWindows(base, "2027-02-02", "tue", h(9), h(17), TZ)).toEqual([]);
    expect(freeWindows(base, "2027-02-03", "wed", h(9), h(17), TZ)).toEqual([[h(9), h(17)]]);
  });

  it("counts shifts already on the roster and does not double book", () => {
    const p = plan((x) => {
      x.days.mon = { open: h(9), close: h(17), needs: [{ start: h(9), end: h(17), people: 1 }] };
    });
    const r = buildAutoRoster({
      plan: p,
      weekMonday: WEEK,
      timeZone: TZ,
      workplaceId: "wp1",
      people: [person("A"), person("B")],
      existing: [{ employeeId: "A", workplaceId: "wp1", startsAt: "2027-02-01T09:00:00+11:00", endsAt: "2027-02-01T17:00:00+11:00" }],
      unpaidMinutesFor: unpaid,
    });
    expect(r.shifts).toEqual([]);
    expect(r.uncovered).toEqual([]);
  });

  it("fills in and checks the cancel and approval settings", async () => {
    const { shiftRulesOf } = await import("@/lib/workforce/auto-roster");
    expect(shiftRulesOf(null)).toEqual({ cancelCutoffHours: 24, weeklyApprovalHours: 38 });
    const ok = sanitizeStaffingPlan({ cancelCutoffHours: 48, weeklyApprovalHours: 40 });
    expect(typeof ok === "object" && shiftRulesOf(ok)).toEqual({ cancelCutoffHours: 48, weeklyApprovalHours: 40 });
    const plain = sanitizeStaffingPlan({});
    expect(typeof plain === "object" && shiftRulesOf(plain)).toEqual({ cancelCutoffHours: 24, weeklyApprovalHours: 38 });
    expect(typeof sanitizeStaffingPlan({ cancelCutoffHours: -1 })).toBe("string");
    expect(typeof sanitizeStaffingPlan({ weeklyApprovalHours: 100 })).toBe("string");
  });

  it("validates the staffing plan", () => {
    expect(typeof sanitizeStaffingPlan({ days: { mon: { open: h(9), close: h(8), needs: [] } } })).toBe("string");
    expect(typeof sanitizeStaffingPlan({ minShiftMinutes: 600, maxShiftMinutes: 300 })).toBe("string");
    const ok = sanitizeStaffingPlan({ days: { mon: { open: h(9), close: h(17), needs: [{ start: h(11), end: h(15), people: 2 }] } } });
    expect(typeof ok).toBe("object");
  });

  it("handles a BTS-sized week quickly", () => {
    const p = plan((x) => {
      for (const d of ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const) x.days[d] = { open: h(8), close: h(22), needs: [{ start: h(8), end: h(22), people: 120 }, { start: h(11), end: h(19), people: 160 }] };
    });
    const people = Array.from({ length: 320 }, (_, i) => person(`P${String(i).padStart(3, "0")}`, { minWeeklyHours: i % 3 === 0 ? 20 : undefined, maxWeeklyHours: 38 }));
    const t0 = Date.now();
    const r = buildAutoRoster({ plan: p, weekMonday: WEEK, timeZone: TZ, workplaceId: "wp1", people, existing: [], unpaidMinutesFor: unpaid });
    expect(Date.now() - t0).toBeLessThan(8000);
    expect(r.shifts.length).toBeGreaterThan(500);
    const perDay = new Map<string, number>();
    for (const s of r.shifts) perDay.set(`${s.employeeId}${s.date}`, (perDay.get(`${s.employeeId}${s.date}`) ?? 0) + 1);
    expect([...perDay.values()].every((n) => n === 1)).toBe(true);
  });
});
