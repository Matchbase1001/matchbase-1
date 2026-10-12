import { describe, expect, it } from "vitest";
import { DEFAULT_PLANS, checkLimit, getPlan, hasFeature, subscriptionGrantsAccess } from "@/lib/billing/plans";
import { suggestMapping, validateRows } from "@/lib/import/csv";
import { checkCriterionText } from "@/lib/fairness/guard";
import { simulate } from "@/lib/simulator/simulate";
import { req, at, NOW } from "./fixtures";

describe("subscription entitlements", () => {
  it("gates features by plan and suggests an upgrade", () => {
    const growth = getPlan(DEFAULT_PLANS, "growth");
    const check = hasFeature(growth, "what_if_simulator");
    expect(check.allowed).toBe(false);
    if (!check.allowed) expect(check.upgradeTo).toBe("business");
    expect(hasFeature(getPlan(DEFAULT_PLANS, "business"), "what_if_simulator").allowed).toBe(true);
  });

  it("enforces numeric limits and unlimited enterprise", () => {
    expect(checkLimit(getPlan(DEFAULT_PLANS, "free"), "activeJobs", 1).allowed).toBe(false);
    expect(checkLimit(getPlan(DEFAULT_PLANS, "growth"), "activeJobs", 4).allowed).toBe(true);
    expect(checkLimit(getPlan(DEFAULT_PLANS, "enterprise"), "activeJobs", 10_000).allowed).toBe(true);
  });

  it("treats cancelled subscriptions as not granting access", () => {
    expect(subscriptionGrantsAccess("canceled")).toBe(false);
    expect(subscriptionGrantsAccess("past_due")).toBe(true);
  });
});

describe("CSV import validation", () => {
  it("suggests mappings from common headers", () => {
    expect(suggestMapping(["Name", "Email Address", "Mobile", "Skills"])).toMatchObject({ fullName: "Name", email: "Email Address", phone: "Mobile", skills: "Skills" });
  });

  it("validates rows and detects duplicates", () => {
    const mapping = { fullName: "Name", email: "Email", availability: "Availability" };
    const rows = [
      { Name: "Ana", Email: "ana@example.com", Availability: "Mon, Sat" },
      { Name: "Ben", Email: "not-an-email", Availability: "" },
      { Name: "Ana 2", Email: "ANA@example.com", Availability: "" },
      { Name: "Cy", Email: "cy@example.com", Availability: "" },
    ];
    const r = validateRows(rows, mapping, new Set(["cy@example.com"]));
    expect(r[0].ok).toBe(true);
    expect(r[0].data?.availabilityDays).toEqual(["mon", "sat"]);
    expect(r[1].ok).toBe(false);
    expect(r[2].duplicateOf).toBe("file");
    expect(r[3].duplicateOf).toBe("existing");
  });
});

describe("fair hiring guard", () => {
  it("blocks protected-characteristic criteria but allows legitimate ones", () => {
    expect(checkCriterionText("Must be under 30 years old").length).toBeGreaterThan(0);
    expect(checkCriterionText("Nationality: Australian")[0].message).toMatch(/work authorisation/);
    expect(checkCriterionText("Working with Children Check")).toHaveLength(0);
    expect(checkCriterionText("Aged care experience")).toHaveLength(0);
    expect(checkCriterionText("Hiring manager approval")).toHaveLength(0);
  });
});

describe("what-if simulation", () => {
  it("shows newly compatible candidates without mutating inputs", () => {
    const base = [req({ id: "exp", attribute: "years_experience", label: "Experience", spec: { type: "numeric", min: 3, unit: "years" } })];
    const relaxed = [req({ id: "exp", attribute: "years_experience", label: "Experience", spec: { type: "numeric", min: 1, unit: "years" } })];
    const applicants = [1, 2, 4].map((y, i) => ({
      applicationId: `a${i}`,
      name: `A${i}`,
      facts: { years_experience: { value: { kind: "number" as const, value: y }, source: "self_reported" as const, updatedAt: at } },
    }));
    const frozen = JSON.stringify(base);
    const diff = simulate({ jobId: "j", version: 1, baseRequirements: base, scenarioRequirements: relaxed, applicants, opts: { now: NOW } });
    expect(diff.before.counts.meets).toBe(1);
    expect(diff.after.counts.meets).toBe(3);
    expect(diff.newlyMeeting.map((n) => n.name)).toEqual(["A0", "A1"]);
    expect(diff.tradeoffs[0]).toMatch(/onboarding/);
    expect(JSON.stringify(base)).toBe(frozen);
    expect(diff.pressureBefore[0].soleBlocker).toBe(2);
  });
});
