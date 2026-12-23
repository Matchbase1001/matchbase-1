import { describe, expect, it } from "vitest";
import { australiaDay, FREE_INTERVIEW_PRACTICES_PER_DAY, remainingFreePractices } from "@/lib/premium/interview-quota";
import { profileReadyForSkillsetMatch } from "@/lib/premium/skillset-matches";
import type { Candidate } from "@/lib/domain/types";

describe("Interview practice quota", () => {
  it("allows 3 free practices and then none", () => {
    expect(FREE_INTERVIEW_PRACTICES_PER_DAY).toBe(3);
    expect(remainingFreePractices(0)).toBe(3);
    expect(remainingFreePractices(3)).toBe(0);
    expect(remainingFreePractices(4)).toBe(0);
  });

  it("uses an Australia calendar day", () => {
    expect(australiaDay(new Date("2026-12-22T14:00:00.000Z"))).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe("Skillset match readiness", () => {
  it("asks for skills and employment when the profile is empty", () => {
    const candidate = { skills: [], experience: [], yearsExperience: 0 } as unknown as Candidate;
    expect(profileReadyForSkillsetMatch(candidate).ready).toBe(false);
  });
});
