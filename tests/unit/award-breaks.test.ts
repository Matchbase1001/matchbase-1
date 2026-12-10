import { describe, expect, it } from "vitest";
import { formatAwardBreakSummary, payableFromWorkedMinutes, planAwardBreaks, placeRetailBreaks, placeRetailBreaksChecked, unpaidMinutesByLine } from "@/lib/workforce/award-breaks";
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

describe("payable hours from worked time", () => {
  it("deducts only the unpaid meal for a confirmed ordinary retail shift", () => {
    const six = payableFromWorkedMinutes({ workedMinutes: 6 * 60, confirmation: confirmedRetail, onDate: "2026-11-02" });
    expect(six.applied).toBe(true);
    expect(six.paidMinutes).toBe(10);
    expect(six.unpaidMinutes).toBe(30);
    expect(six.payableMinutes).toBe(6 * 60 - 30);

    const eight = payableFromWorkedMinutes({ workedMinutes: 8 * 60, confirmation: confirmedRetail, onDate: "2026-11-02" });
    expect(eight.paidMinutes).toBe(20);
    expect(eight.unpaidMinutes).toBe(30);
    expect(eight.payableMinutes).toBe(8 * 60 - 30);

    const ten = payableFromWorkedMinutes({ workedMinutes: 10 * 60, confirmation: confirmedRetail, onDate: "2026-11-02" });
    expect(ten.unpaidMinutes).toBe(60);
    expect(ten.paidMinutes).toBe(20);
    expect(ten.payableMinutes).toBe(10 * 60 - 60);

    const five = payableFromWorkedMinutes({ workedMinutes: 5 * 60, confirmation: confirmedRetail, onDate: "2026-11-02" });
    expect(five.unpaidMinutes).toBe(0);
    expect(five.paidMinutes).toBe(10);
    expect(five.payableMinutes).toBe(5 * 60);
  });

  it("does not deduct a break when the instrument is missing, shiftwork, or not yet in effect", () => {
    const missing = payableFromWorkedMinutes({ workedMinutes: 8 * 60 });
    expect(missing.applied).toBe(false);
    expect(missing.unpaidMinutes).toBe(0);
    expect(missing.payableMinutes).toBe(8 * 60);

    const shiftwork = payableFromWorkedMinutes({
      workedMinutes: 8 * 60,
      confirmation: { ...confirmedRetail, shiftwork: true },
      onDate: "2026-11-02",
    });
    expect(shiftwork.payableMinutes).toBe(8 * 60);

    const early = payableFromWorkedMinutes({
      workedMinutes: 6 * 60,
      confirmation: confirmedRetail,
      onDate: "2026-06-01",
    });
    expect(early.applied).toBe(false);
    expect(early.payableMinutes).toBe(6 * 60);
  });

  it("puts the day's unpaid meal on the longest earnings line", () => {
    expect(unpaidMinutesByLine([5 * 60, 3 * 60], 30)).toEqual([30, 0]);
    expect(unpaidMinutesByLine([0, 8 * 60], 30)).toEqual([0, 30]);
  });
});
