import { describe, expect, it } from "vitest";
import { formatAwardBreakSummary, planAwardBreaks, placeRetailBreaks, placeRetailBreaksChecked } from "@/lib/workforce/award-breaks";
import type { InstrumentConfirmation } from "@/lib/domain/workforce";

const confirmedRetail: InstrumentConfirmation = {
  kind: "modern_award",
  awardCode: "MA000004",
  classificationId: "retail_level_1",
  employmentCategory: "part_time",
  shiftwork: false,
  effectiveFrom: "2026-07-01",
  reviewStatus: "confirmed",
};

function totals(minutes: number) {
  const breaks = placeRetailBreaks(minutes);
  return {
    paid: breaks.filter((b) => b.paid).reduce((s, b) => s + b.durationMinutes, 0),
    unpaid: breaks.filter((b) => !b.paid).reduce((s, b) => s + b.durationMinutes, 0),
    breaks,
  };
}

describe("MA000004 rest and meal breaks", () => {
  it("gives nothing under 4 hours", () => {
    expect(totals(3 * 60)).toEqual({ paid: 0, unpaid: 0, breaks: [] });
  });

  it("gives one 10 minute paid rest from 4 hours up to 5 hours", () => {
    expect(totals(4 * 60).paid).toBe(10);
    expect(totals(4 * 60).unpaid).toBe(0);
    expect(totals(5 * 60).paid).toBe(10);
    expect(totals(5 * 60).unpaid).toBe(0);
  });

  it("gives 10 minutes paid and 30 minutes unpaid between 5 and 7 hours", () => {
    const six = totals(6 * 60);
    expect(six.paid).toBe(10);
    expect(six.unpaid).toBe(30);
    const justOverFive = totals(5 * 60 + 1);
    expect(justOverFive.paid).toBe(10);
    expect(justOverFive.unpaid).toBe(30);
  });

  it("gives two paid rests and one unpaid meal from 7 hours up to 10", () => {
    const eight = totals(8 * 60);
    expect(eight.paid).toBe(20);
    expect(eight.unpaid).toBe(30);
    expect(eight.breaks.filter((b) => b.paid)).toHaveLength(2);
  });

  it("gives two paid rests and two unpaid meals from 10 hours", () => {
    const ten = totals(10 * 60);
    expect(ten.paid).toBe(20);
    expect(ten.unpaid).toBe(60);
  });

  it("keeps breaks out of the first and last hour and separate from each other", () => {
    for (const minutes of [4 * 60, 6 * 60, 8 * 60, 10 * 60]) {
      const breaks = placeRetailBreaks(minutes);
      for (const b of breaks) {
        expect(b.startOffsetMinutes).toBeGreaterThanOrEqual(60);
        expect(b.startOffsetMinutes + b.durationMinutes).toBeLessThanOrEqual(minutes - 60);
      }
      for (let i = 0; i < breaks.length; i++) {
        for (let j = i + 1; j < breaks.length; j++) {
          const a = breaks[i]!;
          const b = breaks[j]!;
          const gap = b.startOffsetMinutes - (a.startOffsetMinutes + a.durationMinutes);
          expect(gap).toBeGreaterThan(0);
        }
      }
      const meal = breaks.find((b) => b.kind === "meal");
      if (meal) expect(meal.startOffsetMinutes).toBeLessThanOrEqual(5 * 60);
    }
  });

  it("plans ordinary MA000004 breaks only after that instrument is confirmed", () => {
    const titled = planAwardBreaks({
      industry: "Retail",
      roleTitle: "Store Manager",
      shiftMinutes: 8 * 60,
      assigned: true,
    });
    expect(titled.awardId).toBeNull();
    expect(titled.breaks).toEqual([]);
    expect(titled.basis).toContain("not confirmed");

    const confirmed = planAwardBreaks({ shiftMinutes: 6 * 60, assigned: true, confirmation: confirmedRetail });
    expect(confirmed.awardId).toBe("MA000004");
    expect(confirmed.complete).toBe(true);
    expect(confirmed.paidMinutes).toBe(10);
    expect(confirmed.unpaidMinutes).toBe(30);
    expect(formatAwardBreakSummary(confirmed)).toContain("10 min paid rest");
    expect(formatAwardBreakSummary(confirmed)).toContain("30 min unpaid meal");
  });

  it("does not return a successful plan when a required break cannot be placed", () => {
    const placed = placeRetailBreaksChecked(4 * 60, { earliest: 60, latestEnd: 65 });
    expect(placed.ok).toBe(false);
    expect(placed.breaks).toEqual([]);
    expect(placed.missing).toBe(1);
    const plan = planAwardBreaks({
      shiftMinutes: 4 * 60,
      assigned: true,
      confirmation: confirmedRetail,
    });
    expect(plan.complete).toBe(true);
    expect(plan.breaks).toHaveLength(1);
  });

  it("does not apply the ordinary table to shiftwork, apprentices or an unassigned shift", () => {
    const shiftwork = planAwardBreaks({
      shiftMinutes: 8 * 60,
      assigned: true,
      confirmation: { ...confirmedRetail, shiftwork: true },
    });
    expect(shiftwork.awardId).toBeNull();
    expect(shiftwork.basis).toContain("shiftwork");

    const apprentice = planAwardBreaks({
      shiftMinutes: 8 * 60,
      assigned: true,
      confirmation: { ...confirmedRetail, employmentCategory: "apprentice" },
    });
    expect(apprentice.breaks).toEqual([]);
    expect(apprentice.basis).toContain("apprentice");

    const open = planAwardBreaks({ industry: "Retail", roleTitle: "Retail Team Member", shiftMinutes: 8 * 60, assigned: false });
    expect(open.provisional).toBe(true);
    expect(open.awardId).toBeNull();

    const beforeStart = planAwardBreaks({
      shiftMinutes: 8 * 60,
      assigned: true,
      confirmation: confirmedRetail,
      onDate: "2026-06-01",
    });
    expect(beforeStart.breaks).toEqual([]);
    expect(beforeStart.basis).toContain("2026-07-01");
  });

  it("treats a 120 minute daylight-saving elapsed shift as under 4 hours", () => {
    expect(placeRetailBreaks(120)).toEqual([]);
  });
});
