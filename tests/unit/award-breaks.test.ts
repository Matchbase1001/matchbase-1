import { describe, expect, it } from "vitest";
import { formatAwardBreakSummary, planAwardBreaks, placeRetailBreaks } from "@/lib/workforce/award-breaks";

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

  it("uses the retail award for a retail business or a retail job", () => {
    const retailOrg = planAwardBreaks({ industry: "Retail", roleTitle: "Café Attendant", shiftMinutes: 6 * 60 });
    expect(retailOrg.awardId).toBe("MA000004");

    const cafeInMixed = planAwardBreaks({
      industry: "Multi-sector (retail, hospitality, health, technology)",
      roleTitle: "Café Attendant",
      shiftMinutes: 6 * 60,
    });
    expect(cafeInMixed.awardId).toBeNull();

    const multi = planAwardBreaks({ industry: "Multi-sector", roleTitle: "Retail Team Member", shiftMinutes: 6 * 60 });
    expect(multi.awardId).toBe("MA000004");
    expect(multi.paidMinutes).toBe(10);
    expect(multi.unpaidMinutes).toBe(30);
    expect(formatAwardBreakSummary(multi)).toContain("10 min paid rest");
    expect(formatAwardBreakSummary(multi)).toContain("30 min unpaid meal");

    const named = planAwardBreaks({
      industry: "Multi-sector (retail, hospitality, health, technology)",
      roleTitle: "Store Manager",
      shiftMinutes: 8 * 60,
    });
    expect(named.awardId).toBe("MA000004");
    expect(named.paidMinutes).toBe(20);
    expect(named.unpaidMinutes).toBe(30);
  });
});
