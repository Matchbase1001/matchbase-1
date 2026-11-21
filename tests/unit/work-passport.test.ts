import { describe, expect, it } from "vitest";
import { emptyAvailability, coversSlot } from "@/lib/domain/time";
import type { Candidate, ExperienceEntry } from "@/lib/domain/types";
import { addRoleSkillsToProfile, mergeExperience } from "@/lib/profile/experience";
import { credentialTiming, employerNameMatches, shareableVerification } from "@/lib/profile/passport";
import { keepKnownSuggestions, suggestSkillsFromText, suggestSummaryFromOwnText } from "@/lib/profile/skill-suggestions";
import { externalGapMatches } from "@/lib/workforce/external-gap";

const role = (patch: Partial<ExperienceEntry> = {}): ExperienceEntry => ({
  id: "exp_1",
  title: "Retail Assistant",
  employer: "Northwind Collective",
  industry: "Retail",
  startDate: "2024-01-01",
  endDate: undefined,
  responsibilities: "Cash handling and customer service on the register.",
  source: "self_reported",
  ...patch,
});

describe("work passport suggestions", () => {
  it("only suggests catalog skills written in the candidate's own text", () => {
    const hits = suggestSkillsFromText("Cash handling and customer service on the register.", []);
    expect(hits).toContain("Cash handling");
    expect(hits).toContain("Customer service");
    expect(hits.join(" ")).not.toMatch(/forklift|react|sql/i);
  });

  it("drops a skill a model invented", () => {
    expect(keepKnownSuggestions(["Cash handling", "Brain surgery"], ["Cash handling"])).toEqual(["Cash handling"]);
  });

  it("does not invent a summary when the candidate has written nothing", () => {
    expect(suggestSummaryFromOwnText({ headline: "", summary: "", responsibilities: [] })).toBeNull();
  });
});

describe("employment verification stays attached to the same claim", () => {
  it("keeps a confirmation when the wording changes but the job does not", () => {
    const prior = [role({ verification: { status: "verified", method: "matchbase_employer", verifiedAt: "2026-01-01" } })];
    const next = mergeExperience(prior, [{ ...prior[0], responsibilities: "Cash handling, opening, and closing." }], () => "exp_new");
    expect(next[0].verification?.status).toBe("verified");
  });

  it("drops a confirmation when the employer changes", () => {
    const prior = [role({ verification: { status: "verified", method: "external_link" } })];
    const next = mergeExperience(prior, [{ ...prior[0], employer: "Another Shop" }], () => "exp_new");
    expect(next[0].verification).toBeUndefined();
    expect(next[0].source).toBe("self_reported");
  });

  it("adds role skills to the profile without removing skills that left a role", () => {
    expect(addRoleSkillsToProfile(["Cash handling", "Barista"], [{ skills: ["POS systems"] }, { skills: [] }])).toEqual(["Cash handling", "Barista", "POS systems"]);
  });

  it("hides a confirmation the candidate withdrew from view, and never treats a file as verified", () => {
    expect(shareableVerification({ status: "verified", hiddenFromShare: true })).toBeUndefined();
    expect(shareableVerification({ status: "pending", method: "evidence", evidence: { storageKey: "c/qual_1.pdf", fileName: "letter.pdf", mimeType: "application/pdf", sizeBytes: 10, uploadedAt: "2026-01-01" } })?.status).toBe("pending");
  });
});

describe("availability overlap", () => {
  it("does not treat a missing, unsure, or open-ended day as confirmed available", () => {
    expect(coversSlot(undefined, { day: "mon", start: 9 * 60, end: 17 * 60 }).status).toBe("unknown");
    const unsure = emptyAvailability("Australia/Sydney");
    unsure.days.mon = { status: "unknown", blocks: [] };
    expect(coversSlot(unsure, { day: "mon", start: 9 * 60, end: 17 * 60 }).status).toBe("unknown");
    const flexible = emptyAvailability("Australia/Sydney");
    flexible.days.mon = { status: "available", blocks: [{ start: 9 * 60, end: null }] };
    expect(coversSlot(flexible, { day: "mon", start: 9 * 60, end: 17 * 60 }).status).toBe("unknown");
  });

  it("requires the time range, not just an available day", () => {
    const week = emptyAvailability("Australia/Sydney");
    week.days.tue = { status: "available", blocks: [{ start: 9 * 60, end: 12 * 60 }] };
    const slot = { day: "tue" as const, start: 9 * 60, end: 17 * 60 };
    const result = coversSlot(week, slot);
    expect(result.status).toBe("unavailable");
    if (result.status === "unavailable") expect(result.reason).toMatch(/partly/i);
  });

  it("keeps the existing three-quarter overlap as available", () => {
    const week = emptyAvailability("Australia/Sydney");
    week.days.wed = { status: "available", blocks: [{ start: 9 * 60, end: 12 * 60 }] };
    expect(coversSlot(week, { day: "wed", start: 9 * 60, end: 13 * 60 }).status).toBe("available");
  });
});

describe("roster gap talent", () => {
  it("counts a discoverable candidate only when their hours cover the shift", () => {
    const available = emptyAvailability("Australia/Sydney");
    available.days.sat = { status: "available", blocks: [{ start: 9 * 60, end: 17 * 60 }] };
    const unsure = emptyAvailability("Australia/Sydney");
    unsure.days.sat = { status: "unknown", blocks: [] };
    const shift = {
      startsAt: "2026-11-21T09:00:00+11:00",
      endsAt: "2026-11-21T13:00:00+11:00",
      timezone: "Australia/Sydney",
      roleTitle: "Retail",
      requiredSkills: ["Cash handling"],
      requiredQualifications: [],
    };
    const person = (id: string, availability: typeof available, discoverable = true): Candidate =>
      ({
        id,
        fullName: id,
        preferredName: id,
        email: `${id}@example.com`,
        location: { lat: 0, lng: 0, label: "Sydney", city: "Sydney", country: "Australia" },
        headline: "",
        summary: "",
        searchStatus: "actively_looking",
        experience: [],
        skills: ["Cash handling"],
        qualifications: [],
        yearsExperience: 1,
        availability,
        preferences: { desiredTitles: [], industries: [], employmentTypes: [], arrangements: [], preferredLocations: [], willingToRelocate: false },
        marketplace: { discoverable, paused: false, hiddenOrgIds: [] },
        consents: [],
        notificationPrefs: { inApp: true, email: false, clarificationRequests: true, invitations: true, jobRecommendations: false, maxClarificationsPerWeek: 3 },
        profileUpdatedAt: "2026-01-01",
        availabilityUpdatedAt: "2026-01-01",
        salaryUpdatedAt: "2026-01-01",
        createdAt: "2026-01-01",
        applicantOnly: false,
        isDemo: true,
      }) as Candidate;
    const matches = externalGapMatches(shift, [person("cand_ok", available), person("cand_unsure", unsure), person("cand_hidden", available, false)], ["cand_ok"]);
    expect(matches.map((match) => match.candidateId)).toEqual([]);
    const open = externalGapMatches(shift, [person("cand_ok", available), person("cand_unsure", unsure)], []);
    expect(open.map((match) => match.candidateId)).toEqual(["cand_ok"]);
  });
});

describe("credential and employer names", () => {
  it("flags an expired credential without deleting it", () => {
    expect(credentialTiming("2020-01-01", new Date("2026-11-21T00:00:00Z"))).toBe("expired");
    expect(credentialTiming("2026-12-01", new Date("2026-11-21T00:00:00Z"))).toBe("soon");
  });

  it("matches an organisation name without requiring the legal suffix", () => {
    expect(employerNameMatches("Northwind Collective", "Northwind")).toBe(true);
    expect(employerNameMatches("Northwind Collective", "Hybe")).toBe(false);
  });
});
