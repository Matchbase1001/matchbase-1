import { describe, expect, it } from "vitest";
import { applyClarificationAnswer, selectQuestionsToAsk, validateAnswer } from "@/lib/matching/clarification";
import { evaluateRequirement } from "@/lib/matching/evaluate";
import { evaluateCandidateSide } from "@/lib/matching/two-way";
import { NOW, at, availability, sat, saturdayEvening, req, hm } from "./fixtures";
import type { Candidate, Facts, Job } from "@/lib/domain/types";

describe("missing information detection and clarification", () => {
  const facts: Facts = { availability: { value: { kind: "availability", value: availability({ sat: sat(hm(9), null) }) }, source: "self_reported", updatedAt: at } };

  it("validates answers on the server", () => {
    expect(validateAnswer("yes_no", "yes")).toEqual({ ok: true, value: true });
    expect(validateAnswer("yes_no", "maybe").ok).toBe(false);
    expect(validateAnswer("number", "abc").ok).toBe(false);
    expect(validateAnswer("date", "2026-13-40").ok).toBe(false);
    expect(validateAnswer("choice", "C", ["A", "B"]).ok).toBe(false);
  });

  it("applies a yes answer to the exact slot and resolves the requirement", () => {
    const before = evaluateRequirement(saturdayEvening, facts, { now: NOW });
    const missing = before.missing[0];
    const next = applyClarificationAnswer(facts, missing, saturdayEvening, true, NOW);
    const after = evaluateRequirement(saturdayEvening, next, { now: NOW });
    expect(before.status).toBe("unknown");
    expect(after.status).toBe("met");
    expect(next.availability?.source).toBe("clarification");
  });

  it("applies a no answer as an explicit unavailability", () => {
    const missing = evaluateRequirement(saturdayEvening, facts, { now: NOW }).missing[0];
    const next = applyClarificationAnswer(facts, missing, saturdayEvening, false, NOW);
    expect(evaluateRequirement(saturdayEvening, next, { now: NOW }).status).toBe("not_met");
  });

  it("records qualification confirmations as candidate-provided, not verified", () => {
    const q = req({ id: "rsa", attribute: "qualifications", label: "RSA", spec: { type: "qualification", names: ["RSA"], mustBeCurrent: true, requireEvidence: false } });
    const missing = evaluateRequirement(q, {}, { now: NOW }).missing[0];
    const next = applyClarificationAnswer({}, missing, q, true, NOW);
    const r = evaluateRequirement(q, next, { now: NOW });
    expect(r.status).toBe("met");
    expect(r.evidence?.source).toBe("clarification");
  });

  it("avoids repeated questions and respects caps", () => {
    const m = evaluateRequirement(saturdayEvening, facts, { now: NOW }).missing;
    expect(selectQuestionsToAsk(m, [{ requirementId: "sat-eve", slot: m[0].slot }], 5)).toHaveLength(0);
    expect(selectQuestionsToAsk(m, [], 0)).toHaveLength(0);
    expect(selectQuestionsToAsk(m, [], 3)).toHaveLength(1);
  });
});

describe("candidate-side job compatibility", () => {
  const job = {
    title: "Retail Team Member",
    industry: "Retail",
    employmentTypes: ["part_time"],
    arrangement: "onsite",
    salary: { min: 28, max: 32, currency: "AUD", period: "hour" },
    weeklyHours: { min: 15, max: 25 },
    location: { lat: -33.8688, lng: 151.2093, label: "Sydney CBD", city: "Sydney", country: "Australia" },
  } as unknown as Job;

  const candidate: Pick<Candidate, "preferences" | "location"> = {
    location: { lat: -33.8915, lng: 151.2767, label: "Bondi", city: "Sydney", country: "Australia" },
    preferences: {
      desiredTitles: ["Retail assistant"],
      industries: ["Retail"],
      employmentTypes: ["part_time", "casual"],
      arrangements: ["onsite"],
      salary: { amount: 30, currency: "AUD", period: "hour" },
      weeklyHours: { min: 30, max: 38 },
      preferredLocations: [],
      maxCommuteKm: 15,
      willingToRelocate: false,
    },
  };

  it("reports each preference dimension separately", () => {
    const r = evaluateCandidateSide(job, candidate);
    const byKey = Object.fromEntries(r.dimensions.map((d) => [d.key, d.status]));
    expect(byKey.salary).toBe("aligned");
    expect(byKey.location).toBe("aligned");
    expect(byKey.hours).toBe("misaligned");
    expect(r.summary).toMatch(/below your preferred/);
  });
});
