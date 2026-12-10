import { describe, expect, it } from "vitest";
import { payableFromWorkedMinutes } from "@/lib/workforce/award-breaks";
import { hospitalitySpanBreak, restaurantSpanBreak, retailSpanBreak, workplaceIndustryById } from "@/lib/workforce/industry-awards";
import type { InstrumentConfirmation } from "@/lib/domain/workforce";

const retail = workplaceIndustryById("retail");
const hospitality = workplaceIndustryById("hospitality");
const restaurants = workplaceIndustryById("restaurants");

const confirmedRetail: InstrumentConfirmation = {
  kind: "modern_award",
  awardCode: "MA000004",
  classificationId: "retail_level_1",
  employmentCategory: "part_time",
  shiftwork: false,
  effectiveFrom: "2026-07-01",
  reviewStatus: "confirmed",
};

describe("industry award breaks", () => {
  it("lets a retail workplace set each unpaid meal from 30 to 60 minutes", () => {
    expect(retailSpanBreak(6 * 60, 30).unpaidMinutes).toBe(30);
    expect(retailSpanBreak(8 * 60, 45).unpaidMinutes).toBe(45);
    expect(retailSpanBreak(8 * 60, 45).paidMinutes).toBe(20);
    expect(retailSpanBreak(10 * 60, 45).unpaidMinutes).toBe(90);
    expect(retailSpanBreak(8 * 60, 90).unpaidMinutes).toBe(60);
    expect(retailSpanBreak(8 * 60, 10).unpaidMinutes).toBe(30);
  });

  it("keeps hospitality and restaurant meals at the 30 minute minimum", () => {
    expect(hospitalitySpanBreak(6 * 60).unpaidMinutes).toBe(0);
    expect(hospitalitySpanBreak(6 * 60 + 1).unpaidMinutes).toBe(30);
    expect(hospitalitySpanBreak(8 * 60)).toMatchObject({ unpaidMinutes: 30, paidMinutes: 0 });
    expect(hospitalitySpanBreak(9 * 60)).toMatchObject({ unpaidMinutes: 30, paidMinutes: 20 });
    expect(hospitalitySpanBreak(11 * 60)).toMatchObject({ unpaidMinutes: 30, paidMinutes: 40 });
    expect(restaurantSpanBreak(5 * 60).unpaidMinutes).toBe(30);
    expect(restaurantSpanBreak(4 * 60).unpaidMinutes).toBe(0);
    expect(restaurantSpanBreak(11 * 60)).toMatchObject({ unpaidMinutes: 30, paidMinutes: 40 });
  });

  it("uses the workplace award when the employee has no confirmed instrument", () => {
    const eight = payableFromWorkedMinutes({
      workedMinutes: 8 * 60,
      workplaceIndustry: hospitality,
      unpaidMealMinutes: 45,
    });
    expect(eight.applied).toBe(true);
    expect(eight.unpaidMinutes).toBe(30);
    expect(eight.payableMinutes).toBe(8 * 60 - 30);
  });

  it("does not let the workplace award replace shiftwork or an unknown industry", () => {
    const shiftwork = payableFromWorkedMinutes({
      workedMinutes: 8 * 60,
      confirmation: { ...confirmedRetail, shiftwork: true },
      onDate: "2026-11-02",
      workplaceIndustry: retail,
      unpaidMealMinutes: 45,
    });
    expect(shiftwork.applied).toBe(false);
    expect(shiftwork.payableMinutes).toBe(8 * 60);

    const other = payableFromWorkedMinutes({
      workedMinutes: 8 * 60,
      workplaceIndustry: workplaceIndustryById("other"),
    });
    expect(other.applied).toBe(false);
    expect(other.payableMinutes).toBe(8 * 60);
  });

  it("uses a confirmed retail instrument and the workplace meal length together", () => {
    const eight = payableFromWorkedMinutes({
      workedMinutes: 8 * 60,
      confirmation: confirmedRetail,
      onDate: "2026-11-02",
      workplaceIndustry: restaurants,
      unpaidMealMinutes: 50,
    });
    expect(eight.unpaidMinutes).toBe(50);
    expect(eight.paidMinutes).toBe(20);
    expect(eight.payableMinutes).toBe(8 * 60 - 50);
  });
});
