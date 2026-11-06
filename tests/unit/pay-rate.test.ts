import { describe, expect, it } from "vitest";
import type { ClassificationChange, InstrumentConfirmation } from "@/lib/domain/workforce";
import {
  appendClassificationChange,
  assertSameOrg,
  importRateRows,
  rateOnDate,
  selectHourlyRate,
  type RateCatalogueEntry,
} from "@/lib/workforce/pay-rate";
import { reconcileBreaks } from "@/lib/workforce/break-reconciliation";

const confirmation: InstrumentConfirmation = {
  kind: "modern_award",
  awardCode: "MA000004",
  classificationId: "retail_level_1",
  employmentCategory: "casual",
  shiftwork: false,
  effectiveFrom: "2026-01-01",
  reviewStatus: "confirmed",
};

function entry(overrides: Partial<RateCatalogueEntry> = {}): RateCatalogueEntry {
  return {
    awardCode: "MA000004",
    classificationId: "retail_level_1",
    employmentCategory: "casual",
    minimumHourlyCents: 2000,
    casualLoadingBps: 2500,
    effectiveFrom: "2026-01-01",
    effectiveTo: "2026-07-01",
    sourceId: "fixture:not-a-live-feed",
    retrievedAt: "2026-11-05T00:00:00.000Z",
    reviewStatus: "validated_for_scope",
    ...overrides,
  };
}

describe("hourly rate selection", () => {
  it("does not guess a wage when coverage is unconfirmed or an enterprise agreement applies", () => {
    expect(selectHourlyRate({ confirmation: null, policy: { kind: "award_minimum" }, entries: [entry()], onDate: "2026-03-01" }).status).toBe(
      "unresolved",
    );
    const agreement = selectHourlyRate({
      confirmation: { ...confirmation, kind: "enterprise_agreement", awardCode: undefined },
      policy: { kind: "award_minimum" },
      entries: [entry()],
      onDate: "2026-03-01",
    });
    expect(agreement.contractualHourlyCents).toBeNull();
    expect(agreement.reason).toContain("enterprise agreement");
  });

  it("leaves apprentice and shiftwork rates unresolved", () => {
    const apprentice = selectHourlyRate({
      confirmation: { ...confirmation, employmentCategory: "apprentice" },
      policy: { kind: "award_minimum" },
      entries: [entry()],
      onDate: "2026-03-01",
    });
    expect(apprentice.status).toBe("unresolved");
    expect(apprentice.reason).toContain("apprentice");
    const shiftwork = selectHourlyRate({
      confirmation: { ...confirmation, shiftwork: true },
      policy: { kind: "award_minimum" },
      entries: [entry()],
      onDate: "2026-03-01",
    });
    expect(shiftwork.reason).toContain("shiftwork");
  });

  it("applies casual loading once", () => {
    const decision = selectHourlyRate({
      confirmation,
      policy: { kind: "award_minimum" },
      entries: [entry()],
      onDate: "2026-03-01",
    });
    expect(decision.status).toBe("resolved");
    expect(decision.minimumHourlyCents).toBe(2500);
    expect(decision.contractualHourlyCents).toBe(2500);
    expect(decision.casualLoadingApplied).toBe(true);
  });

  it("keeps an above-award agreed rate and does not add casual loading again", () => {
    const decision = selectHourlyRate({
      confirmation,
      policy: { kind: "fixed_agreed", agreedHourlyCents: 3200 },
      entries: [entry()],
      onDate: "2026-03-01",
    });
    expect(decision.contractualHourlyCents).toBe(3200);
    expect(decision.casualLoadingApplied).toBe(false);
    expect(decision.liftedToMinimum).toBe(false);
  });

  it("does not pay a fixed rate below the loaded minimum", () => {
    const decision = selectHourlyRate({
      confirmation,
      policy: { kind: "fixed_agreed", agreedHourlyCents: 1800 },
      entries: [entry()],
      onDate: "2026-03-01",
    });
    expect(decision.contractualHourlyCents).toBe(2500);
    expect(decision.liftedToMinimum).toBe(true);
  });

  it("uses the catalogue row that covers the work date", () => {
    const later = entry({
      minimumHourlyCents: 2200,
      effectiveFrom: "2026-07-01",
      effectiveTo: undefined,
      sourceId: "fixture:later",
    });
    const before = selectHourlyRate({
      confirmation,
      policy: { kind: "award_minimum" },
      entries: [entry(), later],
      onDate: "2026-06-30",
    });
    const after = selectHourlyRate({
      confirmation,
      policy: { kind: "award_minimum" },
      entries: [entry(), later],
      onDate: "2026-07-01",
    });
    expect(before.contractualHourlyCents).toBe(2500);
    expect(after.contractualHourlyCents).toBe(2750);
    expect(after.sourceId).toBe("fixture:later");
  });

  it("does not use an imported row as a live wage", () => {
    const decision = selectHourlyRate({
      confirmation,
      policy: { kind: "award_minimum" },
      entries: [entry({ reviewStatus: "imported" })],
      onDate: "2026-03-01",
    });
    expect(decision.status).toBe("unresolved");
    expect(decision.contractualHourlyCents).toBeNull();
  });

  it("records an agreed rate when no validated minimum exists, without calling it the award rate", () => {
    const decision = selectHourlyRate({
      confirmation,
      policy: { kind: "fixed_agreed", agreedHourlyCents: 3200 },
      entries: [],
      onDate: "2026-03-01",
    });
    expect(decision.status).toBe("unresolved");
    expect(decision.minimumHourlyCents).toBeNull();
    expect(decision.contractualHourlyCents).toBe(3200);
    expect(decision.reason).toContain("not compared");
  });

  it("applies a future classification change only on and after its effective date", () => {
    const change: ClassificationChange = {
      id: "cls_1",
      idempotencyKey: "emp:2026-12-01:retail_level_2",
      effectiveFrom: "2026-12-01",
      classificationId: "retail_level_2",
      employmentCategory: "casual",
      shiftwork: false,
      policy: { kind: "award_minimum" },
      reason: "Duties moved to level 2",
      status: "approved",
      createdAt: "2026-11-01T00:00:00.000Z",
      createdBy: "usr_1",
    };
    const level2 = entry({
      classificationId: "retail_level_2",
      minimumHourlyCents: 2400,
      effectiveFrom: "2026-01-01",
      effectiveTo: undefined,
      sourceId: "fixture:level-2",
    });
    const earlier = rateOnDate({
      confirmation,
      policy: { kind: "award_minimum" },
      changes: [change],
      entries: [entry({ effectiveTo: undefined }), level2],
      onDate: "2026-11-30",
    });
    const later = rateOnDate({
      confirmation,
      policy: { kind: "award_minimum" },
      changes: [change],
      entries: [entry({ effectiveTo: undefined }), level2],
      onDate: "2026-12-01",
    });
    expect(earlier.contractualHourlyCents).toBe(2500);
    expect(later.contractualHourlyCents).toBe(3000);
    expect(later.sourceId).toBe("fixture:level-2");
  });

  it("does not calculate temporary higher duties", () => {
    const change: ClassificationChange = {
      id: "cls_hd",
      idempotencyKey: "higher",
      effectiveFrom: "2026-03-01",
      classificationId: "retail_level_4",
      employmentCategory: "casual",
      shiftwork: false,
      temporaryHigherDuties: true,
      policy: { kind: "award_minimum" },
      reason: "Covering a supervisor for one week",
      status: "approved",
      createdAt: "2026-03-01T00:00:00.000Z",
      createdBy: "usr_1",
    };
    const decision = rateOnDate({
      confirmation,
      policy: { kind: "award_minimum" },
      changes: [change],
      entries: [entry()],
      onDate: "2026-03-02",
    });
    expect(decision.status).toBe("unresolved");
    expect(decision.reason).toContain("higher duties");
  });

  it("does not store a duplicate classification change", () => {
    const change: ClassificationChange = {
      id: "cls_1",
      idempotencyKey: "same",
      effectiveFrom: "2026-12-01",
      classificationId: "retail_level_2",
      employmentCategory: "casual",
      shiftwork: false,
      policy: { kind: "award_minimum" },
      reason: "Duties",
      status: "approved",
      createdAt: "2026-11-01T00:00:00.000Z",
      createdBy: "usr_1",
    };
    const first = appendClassificationChange([], change);
    const second = appendClassificationChange(first.changes, { ...change, id: "cls_2" });
    expect(first.duplicate).toBe(false);
    expect(second.duplicate).toBe(true);
    expect(second.changes).toHaveLength(1);
  });

  it("rejects a malformed import and ignores a repeated sync event", () => {
    const bad = importRateRows([], [{ awardCode: "MA000004", minimumHourlyCents: -1 }], { eventId: "evt_1" }, []);
    expect(bad.ok).toBe(false);
    expect(bad.entries).toEqual([]);

    const row = entry({ reviewStatus: "imported" });
    const first = importRateRows([], [row], { eventId: "evt_2" }, []);
    const second = importRateRows(first.entries, [row], { eventId: "evt_2" }, first.seenEventIds);
    expect(first.ok).toBe(true);
    expect(second.duplicateEvent).toBe(true);
    expect(second.entries).toHaveLength(1);
  });

  it("does not use a confirmation before its effective date", () => {
    const early = selectHourlyRate({
      confirmation,
      policy: { kind: "award_minimum" },
      entries: [],
      onDate: "2025-12-01",
    });
    expect(early.status).toBe("unresolved");
    expect(early.contractualHourlyCents).toBeNull();
  });

  it("refuses an employee from another organisation", () => {
    expect(assertSameOrg("org_a", "org_b").ok).toBe(false);
    expect(assertSameOrg("org_a", "org_a").ok).toBe(true);
  });
});

describe("actual breaks are not invented from the roster", () => {
  const planned = [
    { startsAt: "2026-11-03T01:00:00.000Z", endsAt: "2026-11-03T01:10:00.000Z", paid: true },
    { startsAt: "2026-11-03T03:00:00.000Z", endsAt: "2026-11-03T03:30:00.000Z", paid: false },
  ];

  it("does not deduct a planned unpaid meal that was not taken", () => {
    const result = reconcileBreaks({ planned, actual: null });
    expect(result.unpaidMinutes).toBe(0);
    expect(result.paidMinutes).toBe(10);
    expect(result.missedUnpaid).toBe(true);
  });

  it("uses a recorded unpaid break once and does not add the planned meal again", () => {
    const actual = [{ startsAt: "2026-11-03T03:00:00.000Z", endsAt: "2026-11-03T03:20:00.000Z", paid: false }];
    const result = reconcileBreaks({ planned, actual });
    expect(result.unpaidMinutes).toBe(20);
    expect(result.paidMinutes).toBe(0);
  });

  it("keeps a recorded paid rest paid", () => {
    const actual = [{ startsAt: "2026-11-03T01:00:00.000Z", endsAt: "2026-11-03T01:10:00.000Z", paid: true }];
    const result = reconcileBreaks({ planned, actual });
    expect(result.paidMinutes).toBe(10);
    expect(result.unpaidMinutes).toBe(0);
  });

  it("deducts an attested unpaid meal once", () => {
    const result = reconcileBreaks({ planned, actual: null, attestedUnpaid: true });
    expect(result.unpaidMinutes).toBe(30);
    expect(result.paidMinutes).toBe(10);
  });
});
