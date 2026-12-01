import { describe, expect, it } from "vitest";
import { subscriptionGrantsPremium, type CandidateSubscription } from "@/lib/premium/types";
import { premiumAnnualSavingCents, PREMIUM_PRICES } from "@/lib/premium/pricing";
import { careerPathways } from "@/lib/premium/career-paths";
import type { Candidate } from "@/lib/domain/types";

function sub(overrides: Partial<CandidateSubscription>): CandidateSubscription {
  return {
    id: "sub",
    userId: "user",
    candidateId: "cand",
    status: "active",
    interval: "month",
    provider: "demo",
    currentPeriodStart: "2026-01-01T00:00:00.000Z",
    currentPeriodEnd: "2026-02-01T00:00:00.000Z",
    cancelAtPeriodEnd: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("Premium entitlement", () => {
  const now = new Date("2026-01-15T00:00:00.000Z");

  it("grants access only while the period is active", () => {
    expect(subscriptionGrantsPremium(sub({}), now)).toBe(true);
    expect(subscriptionGrantsPremium(sub({ cancelAtPeriodEnd: true }), now)).toBe(true);
    expect(subscriptionGrantsPremium(sub({ status: "past_due" }), now)).toBe(false);
    expect(subscriptionGrantsPremium(sub({ status: "canceled" }), now)).toBe(false);
    expect(subscriptionGrantsPremium(sub({ currentPeriodEnd: "2026-01-15T00:00:00.000Z" }), now)).toBe(false);
    expect(subscriptionGrantsPremium(undefined, now)).toBe(false);
  });

  it("prices the annual plan below twelve months", () => {
    expect(PREMIUM_PRICES.month.amountCents).toBe(1900);
    expect(PREMIUM_PRICES.year.amountCents).toBe(14900);
    expect(premiumAnnualSavingCents()).toBe(1900 * 12 - 14900);
  });

  it("does not invent a pathway from an unmatched profile", () => {
    const candidate = { headline: "Accountant", experience: [{ title: "Accountant", industry: "Finance" }] } as Candidate;
    expect(careerPathways(candidate).matched).toBe(false);
    expect(careerPathways(candidate).steps).toEqual([]);
  });

  it("uses a documented pathway only when the saved role matches", () => {
    const candidate = { headline: "Retail team member", experience: [{ title: "Retail assistant", industry: "Retail" }] } as Candidate;
    const path = careerPathways(candidate);
    expect(path.matched).toBe(true);
    expect(path.steps.some((step) => step.title === "Store Manager")).toBe(true);
  });
});
