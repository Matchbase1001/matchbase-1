import { describe, expect, it } from "vitest";
import { assignShifts, generateAlternatives, validatePlan, type WorkforceCandidate, type WorkforcePlanInput } from "@/lib/workforce/optimise";
import { DEFAULT_PLANS, checkLimit, getPlan, hasFeature, subscriptionGrantsAccess } from "@/lib/billing/plans";
import { suggestMapping, validateRows } from "@/lib/import/csv";
import { checkCriterionText } from "@/lib/fairness/guard";
import { simulate } from "@/lib/simulator/simulate";
import { availability, sat, hm, req, at, NOW } from "./fixtures";
import type { StaffingShift } from "@/lib/domain/types";

const shifts: StaffingShift[] = [
  { id: "mon-am", label: "Mon morning", day: "mon", start: hm(8), end: hm(12), required: 2, skills: [] },
  { id: "fri-pm", label: "Fri evening", day: "fri", start: hm(17), end: hm(21), required: 1, skills: [] },
  { id: "sat-pm", label: "Sat afternoon", day: "sat", start: hm(12), end: hm(18), required: 2, skills: ["Cash handling"] },
];

const plan: WorkforcePlanInput = { shifts, hiresTarget: 3, weeklyBudget: 600, currency: "AUD", maxHoursPerWeek: 38, minRestHours: 10 };

function cand(id: string, days: Parameters<typeof availability>[0], rate = 30, skills: string[] = ["Cash handling"], max = 20): WorkforceCandidate {
  return { id, name: id.toUpperCase(), availability: availability(days), maxWeeklyHours: max, hourlyRate: rate, skills, eligible: true };
}

describe("workforce constraint validation", () => {
  it("rejects invalid plans", () => {
    expect(validatePlan({ ...plan, shifts: [] })).toContain("Add at least one shift.");
    expect(validatePlan({ ...plan, shifts: [{ ...shifts[0], end: hm(7) }] })[0]).toMatch(/finish time/);
  });

  it("respects availability, skills, and max hours", () => {
    const a = cand("a", { mon: sat(hm(7), hm(13)), sat: sat(hm(10), hm(19)) }, 30, ["Cash handling"], 6);
    const b = cand("b", { mon: sat(hm(7), hm(13)), fri: sat(hm(16), hm(22)) }, 28, []);
    const { coverage } = assignShifts(plan, [a, b]);
    const sat_ = coverage.find((c) => c.shiftId === "sat-pm")!;
    expect(sat_.assigned).toEqual(["a"]);
    // a is capped at 6h so cannot also take the 4h Monday shift
    expect(coverage.find((c) => c.shiftId === "mon-am")!.assigned).toEqual(["b"]);
  });

  it("never reports an infeasible plan as fully covered", () => {
    const only = [cand("a", { mon: sat(hm(7), hm(13)) })];
    const [best] = generateAlternatives(plan, only);
    expect(best.status).not.toBe("fully_covered");
    expect(best.uncovered.length).toBeGreaterThan(0);
    expect(best.complianceNote).toMatch(/Verify/);
  });

  it("finds full coverage when the pool allows it and produces alternatives", () => {
    const pool = [
      cand("a", { mon: sat(hm(7), hm(13)), sat: sat(hm(10), hm(19)) }),
      cand("b", { mon: sat(hm(7), hm(13)), sat: sat(hm(11), hm(20)) }),
      cand("c", { fri: sat(hm(16), hm(22)) }, 25, []),
      cand("d", { fri: sat(hm(16), hm(22)), sat: sat(hm(12), hm(18)) }, 40),
    ];
    const results = generateAlternatives({ ...plan, weeklyBudget: 900 }, pool);
    expect(results[0].status).toBe("fully_covered");
    expect(results[0].coveragePct).toBe(100);
    expect(results.length).toBeGreaterThan(1);
  });
});

describe("subscription entitlements", () => {
  it("gates features by plan and suggests an upgrade", () => {
    const growth = getPlan(DEFAULT_PLANS, "growth");
    const check = hasFeature(growth, "workforce_puzzle");
    expect(check.allowed).toBe(false);
    if (!check.allowed) expect(check.upgradeTo).toBe("business");
    expect(hasFeature(getPlan(DEFAULT_PLANS, "business"), "workforce_puzzle").allowed).toBe(true);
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
