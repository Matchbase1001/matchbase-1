import { describe, expect, it } from "vitest";
import { evaluateApplication, evaluateRequirement, preferenceScore, aggregateEssential } from "@/lib/matching/evaluate";
import { NOW, at, availability, sat, req, saturdayEvening, hm } from "./fixtures";
import type { Facts } from "@/lib/domain/types";

const opts = { now: NOW, jobCountry: "Australia" };

describe("essential requirement evaluation", () => {
  it("treats missing information as unknown, never as failure", () => {
    const r = evaluateRequirement(req({ attribute: "work_rights", spec: { type: "yes_no", expected: true }, label: "Work rights" }), {}, opts);
    expect(r.status).toBe("unknown");
    expect(r.missing[0].question).toContain("right to work in Australia");
  });

  it("fails a clear essential mismatch and passes a match", () => {
    const spec = { type: "yes_no" as const, expected: true };
    const yes = evaluateRequirement(req({ attribute: "work_rights", spec }), { work_rights: { value: { kind: "boolean", value: true }, source: "self_reported", updatedAt: at } }, opts);
    const no = evaluateRequirement(req({ attribute: "work_rights", spec }), { work_rights: { value: { kind: "boolean", value: false }, source: "self_reported", updatedAt: at } }, opts);
    expect(yes.status).toBe("met");
    expect(no.status).toBe("not_met");
  });

  it("aggregates outcomes with not_met taking precedence over unknown", () => {
    expect(aggregateEssential([])).toBe("meets");
    const base = { requirementId: "x", label: "x", weight: 0, score: 0, explanation: "", missing: [] };
    expect(
      aggregateEssential([
        { ...base, kind: "essential", status: "unknown" },
        { ...base, kind: "essential", status: "not_met" },
      ]),
    ).toBe("does_not_meet");
    expect(
      aggregateEssential([
        { ...base, kind: "essential", status: "unknown" },
        { ...base, kind: "essential", status: "met" },
      ]),
    ).toBe("insufficient_info");
    expect(aggregateEssential([{ ...base, kind: "essential", status: "needs_review" }])).toBe("needs_review");
  });

  it("flags expired qualifications when they must be current", () => {
    const r = evaluateRequirement(
      req({ attribute: "qualifications", spec: { type: "qualification", names: ["First Aid"], mustBeCurrent: true, requireEvidence: false } }),
      {
        qualifications: {
          value: { kind: "qualifications", value: [{ name: "First Aid Certificate", expiresAt: "2025-01-01", source: "evidence_uploaded" }] },
          source: "evidence_uploaded",
          updatedAt: at,
        },
      },
      opts,
    );
    expect(r.status).toBe("not_met");
    expect(r.explanation).toContain("expired");
  });

  it("never marks self-reported credentials as verified", () => {
    const r = evaluateRequirement(
      req({ attribute: "qualifications", spec: { type: "qualification", names: ["RSA"], mustBeCurrent: true, requireEvidence: true } }),
      { qualifications: { value: { kind: "qualifications", value: [{ name: "RSA", source: "self_reported" }] }, source: "self_reported", updatedAt: at } },
      opts,
    );
    expect(r.status).toBe("needs_review");
    expect(r.evidence?.detail).toContain("Self-reported");
  });
});

describe("availability overlap", () => {
  it("detects an open-ended Saturday block and asks a targeted question", () => {
    const f: Facts = { availability: { value: { kind: "availability", value: availability({ sat: sat(hm(9), null) }) }, source: "self_reported", updatedAt: at } };
    const r = evaluateRequirement(saturdayEvening, f, opts);
    expect(r.status).toBe("unknown");
    expect(r.missing).toHaveLength(1);
    expect(r.missing[0].question).toBe("Are you available to work on Saturdays until 8 PM?");
  });

  it("meets when the block fully covers the slot and fails when it ends early", () => {
    const ok = evaluateRequirement(
      saturdayEvening,
      { availability: { value: { kind: "availability", value: availability({ sat: sat(hm(9), hm(21)) }) }, source: "self_reported", updatedAt: at } },
      opts,
    );
    const early = evaluateRequirement(
      saturdayEvening,
      { availability: { value: { kind: "availability", value: availability({ sat: sat(hm(9), hm(17)) }) }, source: "self_reported", updatedAt: at } },
      opts,
    );
    expect(ok.status).toBe("met");
    expect(early.status).toBe("not_met");
  });

  it("uses explicit slot confirmations over stated blocks", () => {
    const av = availability({ sat: sat(hm(9), null) });
    av.confirmations.push({ day: "sat", start: hm(12), end: hm(20), available: true, confirmedAt: at });
    const r = evaluateRequirement(saturdayEvening, { availability: { value: { kind: "availability", value: av }, source: "clarification", updatedAt: at } }, opts);
    expect(r.status).toBe("met");
  });

  it("scores preferred weekly availability as a share of shifts", () => {
    const pref = req({
      kind: "preferred",
      weight: 20,
      attribute: "availability",
      label: "Preferred shifts",
      spec: {
        type: "weekly_availability",
        minSlots: 5,
        slots: (["mon", "tue", "wed", "thu", "fri"] as const).map((day) => ({ day, start: hm(9), end: hm(17) })),
      },
    });
    const av = availability({
      mon: sat(hm(8), hm(18)),
      tue: sat(hm(8), hm(18)),
      wed: sat(hm(8), hm(18)),
      thu: sat(hm(8), hm(18)),
      fri: { status: "unavailable", blocks: [] },
    });
    const r = evaluateRequirement(pref, { availability: { value: { kind: "availability", value: av }, source: "self_reported", updatedAt: at } }, opts);
    expect(r.status).toBe("partial");
    expect(r.score).toBe(0.8);
    expect(r.explanation).toContain("4 of 5");
  });
});

describe("salary compatibility", () => {
  const salaryReq = req({
    kind: "preferred",
    weight: 15,
    attribute: "salary_expectation",
    label: "Salary alignment",
    spec: { type: "salary_range", min: 28, max: 32, currency: "AUD", period: "hour" },
  });

  it("is met when expectation is within range across pay periods", () => {
    const r = evaluateRequirement(
      salaryReq,
      { salary_expectation: { value: { kind: "money", value: { amount: 30, currency: "AUD", period: "hour" } }, source: "self_reported", updatedAt: at } },
      opts,
    );
    expect(r.status).toBe("met");
    expect(r.explanation).toContain("within the advertised range");
  });

  it("partially scores modest overages and records a compromise", () => {
    const r = evaluateRequirement(
      salaryReq,
      { salary_expectation: { value: { kind: "money", value: { amount: 34, currency: "AUD", period: "hour" } }, source: "self_reported", updatedAt: at } },
      opts,
    );
    expect(r.status).toBe("partial");
    expect(r.compromise).toMatch(/above range/);
  });

  it("does not convert currencies — sends to human review", () => {
    const r = evaluateRequirement(
      salaryReq,
      { salary_expectation: { value: { kind: "money", value: { amount: 30, currency: "USD", period: "hour" } }, source: "self_reported", updatedAt: at } },
      opts,
    );
    expect(r.status).toBe("needs_review");
  });
});

describe("weighted preference matching", () => {
  it("only uses selected preferred criteria and reports coverage", () => {
    const base = { requirementId: "x", label: "x", explanation: "", missing: [] };
    const { score, coverage } = preferenceScore([
      { ...base, kind: "preferred", weight: 25, status: "met", score: 1 },
      { ...base, kind: "preferred", weight: 25, status: "partial", score: 0.5 },
      { ...base, kind: "preferred", weight: 50, status: "unknown", score: 0 },
      { ...base, kind: "essential", weight: 0, status: "met", score: 1 },
    ]);
    expect(score).toBe(38); // (25 + 12.5) / 100
    expect(coverage).toBe(0.5);
  });

  it("returns null score when no preferred criteria are configured", () => {
    expect(preferenceScore([]).score).toBeNull();
  });

  it("produces a readable summary and deduplicated missing info", () => {
    const result = evaluateApplication(
      {
        applicationId: "a1",
        jobId: "j1",
        requirementsVersion: 1,
        requirements: [
          saturdayEvening,
          req({ id: "sat-pref", kind: "preferred", weight: 10, attribute: "availability", label: "Saturday evenings", spec: { type: "time_range", slot: { day: "sat", start: hm(12), end: hm(20) } } }),
        ],
        facts: { availability: { value: { kind: "availability", value: availability({ sat: sat(hm(9), null) }) }, source: "self_reported", updatedAt: at } },
      },
      opts,
    );
    expect(result.essential).toBe("insufficient_info");
    expect(result.missing).toHaveLength(1);
    expect(result.summary).toContain("Insufficient information");
  });
});
