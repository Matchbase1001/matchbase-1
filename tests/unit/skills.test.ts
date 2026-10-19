import { describe, expect, it } from "vitest";
import { ALL_SKILLS, canonicalSkill, SKILLS_BY_INDUSTRY } from "@/lib/domain/skills";

describe("canonical skills", () => {
  it("uses the employer spelling for a typed skill", () => {
    expect(canonicalSkill("customer service")).toBe("Customer service");
    expect(canonicalSkill("  CASH HANDLING ")).toBe("Cash handling");
    expect(canonicalSkill("react")).toBe("React");
  });

  it("keeps a skill employers do not filter on", () => {
    expect(canonicalSkill("Flower arranging")).toBe("Flower arranging");
  });

  it("recommends the same labels employers attach to jobs", () => {
    const recommended = Object.values(SKILLS_BY_INDUSTRY).flat();
    expect(recommended).toContain("Customer service");
    expect(new Set(recommended.filter((skill) => !ALL_SKILLS.includes(skill)))).toEqual(new Set());
  });
});
