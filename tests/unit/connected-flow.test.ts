import { describe, expect, it } from "vitest";
import { emptyAvailability } from "@/lib/domain/time";
import type { ApplicationQuestion, Candidate, ExperienceEntry, Facts } from "@/lib/domain/types";
import { mergeProfileFacts, prefillAnswers, profileToFacts } from "@/lib/forms/questions";
import { aggregateEssential, evaluateRequirement, preferenceScore } from "@/lib/matching/evaluate";
import { peopleForDraftShift, type DraftCoveragePerson } from "@/lib/workforce/draft-people";
import { zonedTimeToUtc } from "@/lib/workforce/intervals";
import { NOW, at, req } from "./fixtures";

const opts = { now: NOW, jobCountry: "Australia" };

const skillSpec = { type: "multi_choice" as const, options: ["Cash handling"], accepted: ["Cash handling"], minMatches: 1 };

function role(skills: string[] | undefined, verification?: ExperienceEntry["verification"]): ExperienceEntry {
  return {
    id: "exp_1",
    title: "Retail Assistant",
    employer: "Northwind",
    industry: "Retail",
    startDate: "2024-01-01",
    responsibilities: "Cash handling",
    skills,
    source: "self_reported",
    verification,
  };
}

function candidate(patch: Partial<Candidate> = {}): Candidate {
  return {
    id: "cand_flow",
    fullName: "Test Person",
    preferredName: "Test",
    email: "test@example.com",
    location: { lat: 0, lng: 0, label: "Sydney", city: "Sydney", country: "Australia" },
    headline: "",
    summary: "",
    searchStatus: "actively_looking",
    experience: [],
    skills: [],
    qualifications: [],
    yearsExperience: 1,
    availability: emptyAvailability("Australia/Sydney"),
    preferences: { desiredTitles: [], industries: [], employmentTypes: [], arrangements: [], preferredLocations: [], willingToRelocate: false },
    marketplace: { discoverable: true, paused: false, hiddenOrgIds: [] },
    consents: [],
    notificationPrefs: { inApp: true, email: false, clarificationRequests: true, invitations: true, jobRecommendations: false, maxClarificationsPerWeek: 3 },
    profileUpdatedAt: at,
    availabilityUpdatedAt: at,
    salaryUpdatedAt: at,
    createdAt: at,
    applicantOnly: false,
    isDemo: true,
    ...patch,
  };
}

const questions: ApplicationQuestion[] = [
  { id: "skills", label: "Skills", type: "multi_choice", required: false, options: ["Cash handling", "Forklift"], attribute: "skills", order: 0 },
  { id: "quals", label: "Qualifications", type: "multi_choice", required: false, options: ["RSA"], attribute: "qualifications", order: 1 },
];

describe("profile skills stay one source for new matching", () => {
  it("includes a role skill and an accepted offer, and ignores a declined offer", () => {
    const facts = profileToFacts(
      candidate({
        skills: ["Barista"],
        experience: [role(["Cash handling"])],
        skillOffers: [
          { id: "off_1", name: "POS systems", confirmedByUserId: "u", confirmedByName: "Maya", at, acceptedAt: at },
          { id: "off_2", name: "Forklift", confirmedByUserId: "u", confirmedByName: "Maya", at, declinedAt: at },
        ],
      }),
    );
    expect(facts.skills?.value).toEqual({ kind: "choices", value: ["Barista", "Cash handling", "POS systems"] });
    expect(facts.skills?.verifiedValues).toEqual(["POS systems"]);
  });

  it("does not treat a hidden confirmation or an uploaded file as verified", () => {
    const facts = profileToFacts(
      candidate({
        experience: [
          role(["Cash handling"], { status: "verified", method: "matchbase_employer", hiddenFromShare: true }),
          role(["Barista"], { status: "verified", method: "evidence" }),
        ],
      }),
    );
    expect(facts.skills?.value).toEqual({ kind: "choices", value: ["Cash handling", "Barista"] });
    expect(facts.skills?.verifiedValues).toBeUndefined();
  });

  it("prefills a related skill and a qualification from the profile, and leaves unknown options empty", () => {
    const answers = prefillAnswers(
      { requirements: [], location: { lat: 0, lng: 0, label: "Sydney", city: "Sydney", country: "Australia" } },
      questions,
      candidate({
        experience: [role(["Cash handling"])],
        qualifications: [{ name: "RSA Certificate", source: "self_reported" }],
      }),
    );
    expect(answers.skills).toEqual(["Cash handling"]);
    expect(answers.quals).toEqual(["RSA"]);
    expect(answers.skills).not.toContain("Forklift");
  });

  it("keeps verification only for the skills and qualifications the new application still includes", () => {
    const profile = profileToFacts(
      candidate({
        skills: ["Cash handling", "Barista"],
        experience: [role(["Cash handling"], { status: "verified", method: "external_link" })],
        qualifications: [{ name: "RSA Certificate", source: "employer_confirmed", expiresAt: "2028-07-04" }],
      }),
    );
    const answers: Facts = {
      skills: { value: { kind: "choices", value: ["Barista"] }, source: "self_reported", updatedAt: at },
      qualifications: { value: { kind: "qualifications", value: [{ name: "RSA", source: "self_reported" }] }, source: "self_reported", updatedAt: at },
    };
    const merged = mergeProfileFacts(profile, answers);
    expect(merged.skills?.value).toEqual({ kind: "choices", value: ["Barista"] });
    expect(merged.skills?.verifiedValues).toBeUndefined();
    expect(merged.qualifications?.value.kind === "qualifications" ? merged.qualifications.value.value[0] : null).toMatchObject({
      name: "RSA",
      source: "employer_confirmed",
      expiresAt: "2028-07-04",
    });
  });
});

describe("verified skills rank above the same self-reported skill", () => {
  const essential = req({ id: "skill", label: "Skills", kind: "essential", attribute: "skills", spec: skillSpec });
  const preferred = req({ id: "skill", label: "Skills", kind: "preferred", weight: 50, attribute: "skills", spec: skillSpec });
  const years = req({ id: "years", label: "Years", kind: "preferred", weight: 50, attribute: "years_experience", spec: { type: "numeric", min: 10 } });
  const skillFact = (verified?: string[]): Facts => ({
    skills: { value: { kind: "choices", value: ["Cash handling"] }, source: "self_reported", updatedAt: at, ...(verified ? { verifiedValues: verified } : {}) },
    years_experience: { value: { kind: "number", value: 1 }, source: "self_reported", updatedAt: at },
  });

  it("does not change whether an essential requirement is met", () => {
    const plain = evaluateRequirement(essential, skillFact(), opts);
    const verified = evaluateRequirement(essential, skillFact(["Cash handling"]), opts);
    expect(plain.status).toBe("met");
    expect(verified.status).toBe("met");
    expect(plain.score).toBe(verified.score);
    expect(verified.verified).toBeUndefined();
    expect(aggregateEssential([plain])).toBe("meets");
    expect(aggregateEssential([verified])).toBe("meets");
  });

  it("adds two preference points for a verified preferred skill and explains it", () => {
    const plain = evaluateRequirement(preferred, skillFact(), opts);
    const verified = evaluateRequirement(preferred, skillFact(["Cash handling"]), opts);
    const yearsResult = evaluateRequirement(years, skillFact(), opts);
    expect(plain.score).toBe(1);
    expect(verified.score).toBe(1);
    expect(verified.verified).toBe(true);
    expect(verified.explanation).toContain("Verified: Cash handling");
    expect(plain.explanation).not.toContain("Verified");
    expect(preferenceScore([verified, yearsResult]).score).toBe((preferenceScore([plain, yearsResult]).score ?? 0) + 2);
  });

  it("caps the boost at six points and never above 100", () => {
    const row = (verified: boolean, score: number) => ({
      requirementId: "p",
      label: "Preferred",
      kind: "preferred" as const,
      weight: 10,
      status: "met" as const,
      score,
      verified,
      explanation: "",
      missing: [],
    });
    expect(preferenceScore([row(true, 0.4), row(true, 0.4), row(true, 0.4), row(true, 0.4)]).score).toBe(46);
    expect(preferenceScore([row(true, 1)]).score).toBe(100);
    expect(preferenceScore([row(false, 1)]).score).toBe(100);
  });

  it("boosts an employer-confirmed qualification and not an uploaded file", () => {
    const qualification = req({
      id: "qual",
      label: "RSA",
      kind: "preferred",
      weight: 10,
      attribute: "qualifications",
      spec: { type: "qualification", names: ["RSA"], mustBeCurrent: false, requireEvidence: false },
    });
    const uploaded = evaluateRequirement(
      qualification,
      { qualifications: { value: { kind: "qualifications", value: [{ name: "RSA", source: "evidence_uploaded" }] }, source: "evidence_uploaded", updatedAt: at } },
      opts,
    );
    const confirmed = evaluateRequirement(
      qualification,
      { qualifications: { value: { kind: "qualifications", value: [{ name: "RSA", source: "employer_confirmed" }] }, source: "employer_confirmed", updatedAt: at } },
      opts,
    );
    expect(uploaded.status).toBe("met");
    expect(uploaded.verified).toBeUndefined();
    expect(confirmed.verified).toBe(true);
    expect(confirmed.explanation).toContain("Verified");
    expect(confirmed.score).toBe(uploaded.score);
  });
});

describe("draft shift people", () => {
  const tz = "Australia/Sydney";
  const startsAt = zonedTimeToUtc("2026-11-21", 9 * 60, tz).toISOString();
  const endsAt = zonedTimeToUtc("2026-11-21", 13 * 60, tz).toISOString();
  const draft = { workplaceId: "wp1", workplaceLabel: "Sydney", roleTitle: "Retail Team Member", startsAt, endsAt, timezone: tz };

  function person(id: string, saturday: DraftCoveragePerson["availability"]): DraftCoveragePerson {
    return {
      id,
      fullName: id,
      roleTitle: "Retail Team Member",
      orgId: "org",
      workplaceIds: ["wp1"],
      skills: [],
      qualifications: [],
      status: "active",
      startDate: "2026-01-01",
      availability: saturday,
      leave: [],
      maxWeeklyHours: 38,
      rulesVerified: true,
    };
  }

  function week(block: { start: number; end: number | null } | "unknown" | "unavailable") {
    const availability = emptyAvailability(tz);
    if (block === "unknown") availability.days.sat = { status: "unknown", blocks: [] };
    else if (block === "unavailable") availability.days.sat = { status: "unavailable", blocks: [] };
    else availability.days.sat = { status: "available", blocks: [block] };
    return availability;
  }

  it("separates available, partly available, unconfirmed, and already scheduled", () => {
    const rows = peopleForDraftShift(
      [
        person("Available", week({ start: 9 * 60, end: 17 * 60 })),
        person("Partial", week({ start: 9 * 60, end: 11 * 60 })),
        person("Unsure", week("unknown")),
        person("Flexible", week({ start: 9 * 60, end: null })),
        person("Busy", week({ start: 9 * 60, end: 17 * 60 })),
      ],
      [{ employeeId: "Busy", shiftId: "other", startsAt, endsAt, status: "confirmed" }],
      draft,
    );
    const group = (id: string) => rows.find((row) => row.employeeId === id);
    expect(group("Available")).toMatchObject({ group: "available", selectable: true });
    expect(group("Partial")).toMatchObject({ group: "partly", selectable: true });
    expect(group("Unsure")?.group).toBe("unconfirmed");
    expect(group("Flexible")?.group).toBe("unconfirmed");
    expect(group("Busy")).toMatchObject({ group: "unavailable", selectable: false });
    expect(group("Busy")?.reason).toMatch(/already assigned/i);
  });
});
