import { describe, expect, it } from "vitest";
import { planAwardBreaks } from "@/lib/workforce/award-breaks";
import { workplaceIndustryById } from "@/lib/workforce/industry-awards";

const retail = workplaceIndustryById("retail");
const hospitality = workplaceIndustryById("hospitality");
const restaurants = workplaceIndustryById("restaurants");

const summary = (plan: ReturnType<typeof planAwardBreaks>) =>
  plan.breaks.map((b) => `${b.startOffsetMinutes}+${b.durationMinutes}${b.paid ? "p" : "u"}`);

describe("breaks from the workplace industry", () => {
  it("10am–5pm retail gets two 10 min paid rests and a 30 min unpaid meal", () => {
    const plan = planAwardBreaks({ shiftMinutes: 420, assigned: true, workplaceIndustry: retail, onDate: "2027-02-04" });
    expect(plan.awardId).toBe("MA000004");
    expect(plan.complete).toBe(true);
    expect(plan.paidMinutes).toBe(20);
    expect(plan.unpaidMinutes).toBe(30);
    for (const b of plan.breaks) {
      expect(b.startOffsetMinutes).toBeGreaterThanOrEqual(60);
      expect(b.startOffsetMinutes + b.durationMinutes).toBeLessThanOrEqual(360);
      expect(b.startOffsetMinutes % 5).toBe(0);
    }
    const meal = plan.breaks.find((b) => b.kind === "meal")!;
    expect(meal.startOffsetMinutes).toBeLessThan(300);
  });

  it("applies to open shifts too, marked provisional", () => {
    const plan = planAwardBreaks({ shiftMinutes: 420, assigned: false, workplaceIndustry: retail });
    expect(plan.breaks).toHaveLength(3);
    expect(plan.provisional).toBe(true);
  });

  it("uses the owner's meal length inside 30–60", () => {
    const plan = planAwardBreaks({ shiftMinutes: 420, assigned: true, workplaceIndustry: retail, unpaidMealMinutes: 45 });
    expect(plan.unpaidMinutes).toBe(45);
    const capped = planAwardBreaks({ shiftMinutes: 420, assigned: true, workplaceIndustry: retail, unpaidMealMinutes: 90 });
    expect(capped.unpaidMinutes).toBe(60);
  });

  it("retail table edges", () => {
    const at = (m: number) => planAwardBreaks({ shiftMinutes: m, assigned: true, workplaceIndustry: retail });
    expect(at(230).breaks).toHaveLength(0);
    expect(summary(at(240))).toHaveLength(1);
    expect(at(360).unpaidMinutes).toBe(30);
    expect(at(600).unpaidMinutes).toBe(60);
    expect(at(600).paidMinutes).toBe(20);
  });

  it("hospitality and restaurants follow their own tables", () => {
    const h = (m: number) => planAwardBreaks({ shiftMinutes: m, assigned: true, workplaceIndustry: hospitality });
    expect(h(360).breaks).toHaveLength(0);
    expect(h(420).unpaidMinutes).toBe(30);
    expect(h(540).paidMinutes).toBe(20);
    expect(h(660).paidMinutes).toBe(40);
    const r = (m: number) => planAwardBreaks({ shiftMinutes: m, assigned: true, workplaceIndustry: restaurants });
    expect(r(290).breaks).toHaveLength(0);
    expect(r(300).unpaidMinutes).toBe(30);
    expect(r(660).paidMinutes).toBe(40);
  });

  it("a person's own confirmed arrangement wins over the workplace industry", () => {
    const plan = planAwardBreaks({
      shiftMinutes: 420,
      assigned: true,
      workplaceIndustry: hospitality,
      onDate: "2027-02-04",
      confirmation: { kind: "enterprise_agreement", effectiveFrom: "2026-01-01", reviewStatus: "confirmed" },
    });
    expect(plan.breaks).toHaveLength(0);
    expect(plan.awardId).toBeNull();
  });

  it("no industry chosen means nothing is guessed", () => {
    const plan = planAwardBreaks({ shiftMinutes: 420, assigned: true, workplaceIndustry: workplaceIndustryById("other") });
    expect(plan.breaks).toHaveLength(0);
  });
});
