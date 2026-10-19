import { describe, expect, it } from "vitest";
import { coversSlot, hm } from "@/lib/domain/time";
import { expandSkillTerms, matchedSkill, searchSkillChoices, searchSkills, skillCategories, skillsRelated, suggestSkills } from "@/lib/domain/skill-match";
import { evaluateRequirement } from "@/lib/matching/evaluate";
import { employmentOverlap } from "@/lib/matching/two-way";
import { availability, at, req } from "./fixtures";

describe("shared skill matching", () => {
  it("treats stock inventory as stock control and inventory control", () => {
    expect(skillsRelated("Stock Inventory", "Stock control")).toBe(true);
    expect(skillsRelated("Stock Inventory", "Inventory control")).toBe(true);
    expect(skillsRelated("stock management", "Inventory counts")).toBe(true);
    expect(skillsRelated("Stock Inventory", "React")).toBe(false);
  });

  it("suggests employer skill names and completes partial wording", () => {
    expect(searchSkills("stock inv")).toEqual(expect.arrayContaining(["Stock control", "Inventory control"]));
    expect(searchSkillChoices("stock inv").some((choice) => choice.matchedAs?.toLowerCase().includes("stock inventory"))).toBe(true);
    expect(skillCategories().length).toBeGreaterThan(10);
    expect(searchSkills("python")).toContain("Python");
    expect(suggestSkills(["Stock Inventory"])).not.toContain("Stock control");
    expect(suggestSkills(["Stock Inventory"]).length).toBeGreaterThan(0);
    expect(expandSkillTerms(["Stock control"]).map((term) => term.toLowerCase())).toContain("stock inventory");
  });

  it("counts a related skill toward an employer skill requirement", () => {
    const result = evaluateRequirement(
      req({
        attribute: "skills",
        label: "Key skills",
        spec: { type: "multi_choice", options: ["Stock control", "Customer service"], accepted: ["Stock control", "Customer service"], minMatches: 1 },
      }),
      { skills: { value: { kind: "choices", value: ["Stock Inventory"] }, source: "self_reported", updatedAt: at } },
    );
    expect(result.status).toBe("met");
    expect(result.explanation).toContain("Stock Inventory (matches Stock control)");
    expect(matchedSkill("Customer service", ["Stock Inventory"])).toBeNull();
  });
});

describe("related preferences", () => {
  it("treats neighbouring work types as a partial match", () => {
    expect(employmentOverlap(["casual"], ["part_time"])).toBe("partial");
    expect(employmentOverlap(["part_time"], ["part_time"])).toBe("aligned");
    expect(employmentOverlap(["full_time"], ["casual"])).toBe("none");
  });

  it("covers a shift that overlaps most of the required time", () => {
    const av = availability({ sat: { status: "available", blocks: [{ start: hm(10), end: hm(17) }] } });
    expect(coversSlot(av, { day: "sat", start: hm(9), end: hm(17) }).status).toBe("available");
    expect(coversSlot(av, { day: "sat", start: hm(12), end: hm(20) }).status).toBe("unavailable");
  });

  it("asks when a day is available but has no times", () => {
    const av = availability({ mon: { status: "available", blocks: [] } });
    expect(coversSlot(av, { day: "mon", start: hm(9), end: hm(17) }).status).toBe("unknown");
  });

  it("calls out experience that is close to the minimum", () => {
    const result = evaluateRequirement(req({ attribute: "years_experience", label: "Relevant experience", kind: "essential", spec: { type: "numeric", min: 2, unit: "years" } }), {
      years_experience: { value: { kind: "number", value: 1.6 }, source: "self_reported", updatedAt: at },
    });
    expect(result.status).toBe("not_met");
    expect(result.explanation).toContain("Close to the experience");
  });
});
