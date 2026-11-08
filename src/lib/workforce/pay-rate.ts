/**
 * Selects a contractual hourly rate from a confirmed instrument and an
 * effective-dated catalogue. The catalogue is data the caller supplies.
 * This module does not call the Fair Work Commission API and does not treat
 * an unreviewed import as a live wage.
 */

import type {
  ClassificationChange,
  ContractPolicy,
  InstrumentConfirmation,
  InstrumentEmploymentCategory,
} from "@/lib/domain/workforce";

export type RateReviewStatus = "imported" | "awaiting_review" | "validated_for_scope" | "superseded";

export interface RateCatalogueEntry {
  awardCode: "MA000004";
  classificationId: string;
  employmentCategory: "full_time" | "part_time" | "casual";
  /** Ordinary hourly minimum in cents. Casual loading is not included. */
  minimumHourlyCents: number;
  /** Applied once, and only for casual. 2500 = 25%. */
  casualLoadingBps: number;
  /** Inclusive start, exclusive end. YYYY-MM-DD. */
  effectiveFrom: string;
  effectiveTo?: string;
  sourceId: string;
  retrievedAt: string;
  reviewStatus: RateReviewStatus;
}

export interface RateDecision {
  status: "resolved" | "unresolved";
  reason: string;
  minimumHourlyCents: number | null;
  /** Rate to pay. Casual loading has already been applied once when it applies. */
  contractualHourlyCents: number | null;
  casualLoadingApplied: boolean;
  liftedToMinimum: boolean;
  sourceId: string | null;
  effectiveFrom: string | null;
}

export interface RateImportResult {
  ok: boolean;
  entries: RateCatalogueEntry[];
  errors: string[];
  duplicateEvent: boolean;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A real calendar date, not only a YYYY-MM-DD shape. */
export function isCalendarDate(value: string): boolean {
  if (!DATE.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year!, month! - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month! - 1 && date.getUTCDate() === day;
}

/** A future effective date must not replace the wage used today. */
export function wageChangeAppliesOn(effectiveFrom: string, today: string): boolean {
  return isCalendarDate(effectiveFrom) && isCalendarDate(today) && effectiveFrom <= today;
}

/** Calendar date in a workplace timezone. Not UTC midnight. */
export function localDateInZone(timeZone: string, instant = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(instant);
  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  const day = parts.find((part) => part.type === "day")?.value;
  return `${year}-${month}-${day}`;
}

export function assertSameOrg(actorOrgId: string, employeeOrgId: string): { ok: true } | { ok: false; error: string } {
  if (actorOrgId !== employeeOrgId) return { ok: false, error: "That employee is in another organisation." };
  return { ok: true };
}

function entryCovers(entry: RateCatalogueEntry, onDate: string): boolean {
  if (entry.effectiveFrom > onDate) return false;
  if (entry.effectiveTo && entry.effectiveTo <= onDate) return false;
  return true;
}

export function catalogueEntryOn(
  entries: readonly RateCatalogueEntry[],
  classificationId: string,
  category: "full_time" | "part_time" | "casual",
  onDate: string,
): RateCatalogueEntry | null {
  const matches = entries.filter(
    (entry) =>
      entry.awardCode === "MA000004" &&
      entry.classificationId === classificationId &&
      entry.employmentCategory === category &&
      entryCovers(entry, onDate),
  );
  matches.sort((a, b) => (a.effectiveFrom < b.effectiveFrom ? 1 : a.effectiveFrom > b.effectiveFrom ? -1 : 0));
  return matches[0] ?? null;
}

function loadedMinimum(entry: RateCatalogueEntry, category: InstrumentEmploymentCategory): { cents: number; loadingApplied: boolean } {
  if (category !== "casual") return { cents: entry.minimumHourlyCents, loadingApplied: false };
  const loading = Math.round((entry.minimumHourlyCents * entry.casualLoadingBps) / 10_000);
  return { cents: entry.minimumHourlyCents + loading, loadingApplied: true };
}

function ordinaryBeforeLoading(entry: RateCatalogueEntry, policy: ContractPolicy): number | null {
  if (policy.kind === "award_minimum") return entry.minimumHourlyCents;
  if (policy.kind === "minimum_plus_cents") return entry.minimumHourlyCents + Math.max(0, policy.extraCents ?? 0);
  if (policy.kind === "minimum_plus_percent") {
    const bps = policy.extraPercentBps ?? 0;
    return entry.minimumHourlyCents + Math.round((entry.minimumHourlyCents * bps) / 10_000);
  }
  return null;
}

export function selectHourlyRate(input: {
  confirmation: InstrumentConfirmation | null | undefined;
  policy: ContractPolicy | null | undefined;
  entries: readonly RateCatalogueEntry[];
  onDate: string;
}): RateDecision {
  const confirmation = input.confirmation;
  const unresolved = (reason: string): RateDecision => ({
    status: "unresolved",
    reason,
    minimumHourlyCents: null,
    contractualHourlyCents: null,
    casualLoadingApplied: false,
    liftedToMinimum: false,
    sourceId: null,
    effectiveFrom: null,
  });

  if (!confirmation || confirmation.reviewStatus !== "confirmed") {
    return unresolved("Award coverage is not confirmed. No wage was guessed.");
  }
  if (confirmation.kind === "enterprise_agreement") {
    return unresolved("An enterprise agreement is confirmed. Its rates are not in the modern-award catalogue.");
  }
  if (confirmation.kind !== "modern_award" || confirmation.awardCode !== "MA000004") {
    return unresolved("No supported award is confirmed. No wage was guessed.");
  }
  if (confirmation.shiftwork) {
    return unresolved("Award-defined shiftwork rates are not implemented for this instrument.");
  }
  const category = confirmation.employmentCategory;
  if (category !== "full_time" && category !== "part_time" && category !== "casual") {
    return unresolved(
      category
        ? `${category} rates are not implemented. No ordinary adult rate was applied.`
        : "Employment category is missing. No wage was guessed.",
    );
  }
  if (!confirmation.classificationId) return unresolved("Classification is missing. No wage was guessed.");
  if (!input.policy) return unresolved("A contractual policy is missing. No wage was guessed.");
  if (!isCalendarDate(input.onDate)) return unresolved("The work date is not a calendar date. Today's rate was not used.");
  if (confirmation.effectiveFrom > input.onDate) {
    return unresolved("This confirmation starts later. The current wage was not changed.");
  }

  const entry = catalogueEntryOn(input.entries, confirmation.classificationId, category, input.onDate);
  const agreedOnly =
    input.policy.kind === "fixed_agreed" && input.policy.agreedHourlyCents != null && input.policy.agreedHourlyCents >= 0;
  if (!entry || entry.reviewStatus !== "validated_for_scope") {
    if (agreedOnly) {
      return {
        status: "unresolved",
        reason: entry
          ? `The catalogue row is ${entry.reviewStatus}. The agreed rate is recorded and was not compared with a live minimum.`
          : "No validated minimum covers this date. The agreed rate is recorded and was not compared with a live minimum.",
        minimumHourlyCents: null,
        contractualHourlyCents: input.policy.agreedHourlyCents ?? null,
        casualLoadingApplied: false,
        liftedToMinimum: false,
        sourceId: entry?.sourceId ?? null,
        effectiveFrom: entry?.effectiveFrom ?? null,
      };
    }
    if (!entry) return unresolved("No catalogue rate covers this classification on this date. No wage was guessed.");
    return unresolved(`The catalogue row is ${entry.reviewStatus}. It is not used as a live wage.`);
  }

  const loaded = loadedMinimum(entry, category);
  if (input.policy.kind === "fixed_agreed") {
    const agreed = input.policy.agreedHourlyCents;
    if (agreed == null || agreed < 0) return unresolved("The agreed hourly rate is missing.");
    const lifted = agreed < loaded.cents;
    return {
      status: "resolved",
      reason: lifted
        ? "The agreed rate is below the supported minimum, so the minimum is used. Casual loading was applied once."
        : "The agreed rate is at or above the supported minimum and was kept. Casual loading was not added to it again.",
      minimumHourlyCents: loaded.cents,
      contractualHourlyCents: lifted ? loaded.cents : agreed,
      casualLoadingApplied: loaded.loadingApplied && lifted,
      liftedToMinimum: lifted,
      sourceId: entry.sourceId,
      effectiveFrom: entry.effectiveFrom,
    };
  }

  const before = ordinaryBeforeLoading(entry, input.policy);
  if (before == null) return unresolved("That contractual policy is not supported.");
  const contractual = category === "casual" ? before + Math.round((before * entry.casualLoadingBps) / 10_000) : before;
  return {
    status: "resolved",
    reason:
      category === "casual"
        ? "Casual loading was applied once to the ordinary minimum after the contractual adjustment."
        : "The contractual rate uses the ordinary minimum for this date.",
    minimumHourlyCents: loaded.cents,
    contractualHourlyCents: contractual,
    casualLoadingApplied: category === "casual",
    liftedToMinimum: false,
    sourceId: entry.sourceId,
    effectiveFrom: entry.effectiveFrom,
  };
}

function confirmationFromChange(change: ClassificationChange, base: InstrumentConfirmation | null | undefined): InstrumentConfirmation {
  const kind = change.instrumentKind ?? base?.kind ?? "unresolved";
  return {
    kind,
    awardCode: change.awardCode ?? base?.awardCode,
    classificationId: change.classificationId,
    employmentCategory: change.employmentCategory,
    shiftwork: change.shiftwork,
    effectiveFrom: change.effectiveFrom,
    reviewStatus: kind === "unresolved" ? "unconfirmed" : "confirmed",
    supportingNotes: change.reason,
    confirmedAt: change.createdAt,
    confirmedBy: change.createdBy,
  };
}

/**
 * Latest approved arrangement whose effective date is on or before the work date.
 * A future row does not replace the current arrangement. Same-day rows use the later timestamp.
 */
export function confirmationOnDate(
  base: InstrumentConfirmation | null | undefined,
  changes: readonly ClassificationChange[] | undefined,
  onDate: string,
): { confirmation: InstrumentConfirmation | null; policy: ContractPolicy | null; temporaryHigherDuties: boolean } {
  const candidates: {
    effectiveFrom: string;
    createdAt: string;
    confirmation: InstrumentConfirmation;
    policy: ContractPolicy | null;
    temporaryHigherDuties: boolean;
  }[] = [];
  if (base && base.reviewStatus === "confirmed" && base.effectiveFrom <= onDate) {
    candidates.push({
      effectiveFrom: base.effectiveFrom,
      createdAt: base.confirmedAt ?? "",
      confirmation: base,
      policy: null,
      temporaryHigherDuties: false,
    });
  }
  for (const change of changes ?? []) {
    if (change.status !== "approved" || change.effectiveFrom > onDate) continue;
    candidates.push({
      effectiveFrom: change.effectiveFrom,
      createdAt: change.createdAt,
      confirmation: confirmationFromChange(change, base),
      policy: change.policy,
      temporaryHigherDuties: Boolean(change.temporaryHigherDuties),
    });
  }
  candidates.sort((a, b) => {
    if (a.effectiveFrom !== b.effectiveFrom) return a.effectiveFrom < b.effectiveFrom ? 1 : -1;
    return a.createdAt < b.createdAt ? 1 : -1;
  });
  const chosen = candidates[0];
  if (!chosen) return { confirmation: null, policy: null, temporaryHigherDuties: false };
  return { confirmation: chosen.confirmation, policy: chosen.policy, temporaryHigherDuties: chosen.temporaryHigherDuties };
}

export function rateOnDate(input: {
  confirmation: InstrumentConfirmation | null | undefined;
  policy: ContractPolicy | null | undefined;
  changes?: readonly ClassificationChange[];
  entries: readonly RateCatalogueEntry[];
  onDate: string;
}): RateDecision {
  const applied = confirmationOnDate(input.confirmation, input.changes, input.onDate);
  if (applied.temporaryHigherDuties) {
    return {
      status: "unresolved",
      reason: "Temporary higher duties are not calculated for this instrument.",
      minimumHourlyCents: null,
      contractualHourlyCents: null,
      casualLoadingApplied: false,
      liftedToMinimum: false,
      sourceId: null,
      effectiveFrom: null,
    };
  }
  return selectHourlyRate({
    confirmation: applied.confirmation,
    policy: input.policy && !applied.policy ? input.policy : applied.policy,
    entries: input.entries,
    onDate: input.onDate,
  });
}

function arrangementPayload(change: ClassificationChange): string {
  return JSON.stringify({
    effectiveFrom: change.effectiveFrom,
    classificationId: change.classificationId,
    employmentCategory: change.employmentCategory,
    shiftwork: change.shiftwork,
    policy: change.policy,
    instrumentKind: change.instrumentKind ?? null,
    awardCode: change.awardCode ?? null,
    temporaryHigherDuties: Boolean(change.temporaryHigherDuties),
  });
}

export function appendClassificationChange(
  existing: readonly ClassificationChange[] | undefined,
  change: ClassificationChange,
): { changes: ClassificationChange[]; duplicate: boolean; conflict: boolean } {
  const list = existing ? [...existing] : [];
  const prior = list.find((row) => row.idempotencyKey === change.idempotencyKey);
  if (prior) {
    if (arrangementPayload(prior) !== arrangementPayload(change)) {
      return { changes: list, duplicate: false, conflict: true };
    }
    return { changes: list, duplicate: true, conflict: false };
  }
  list.push(change);
  return { changes: list, duplicate: false, conflict: false };
}

interface ImportEvent {
  eventId: string;
}

export function importRateRows(
  existing: readonly RateCatalogueEntry[],
  rows: readonly unknown[],
  event: ImportEvent,
  seenEventIds: readonly string[],
): RateImportResult & { seenEventIds: string[] } {
  if (seenEventIds.includes(event.eventId)) {
    return { ok: true, entries: [...existing], errors: [], duplicateEvent: true, seenEventIds: [...seenEventIds] };
  }
  const errors: string[] = [];
  const accepted: RateCatalogueEntry[] = [];
  rows.forEach((row, index) => {
    const parsed = parseRateRow(row);
    if (!parsed.ok) errors.push(`Row ${index + 1}: ${parsed.error}`);
    else accepted.push(parsed.entry);
  });
  if (errors.length) {
    return { ok: false, entries: [...existing], errors, duplicateEvent: false, seenEventIds: [...seenEventIds] };
  }
  return {
    ok: true,
    entries: [...existing, ...accepted],
    errors: [],
    duplicateEvent: false,
    seenEventIds: [...seenEventIds, event.eventId],
  };
}

function parseRateRow(row: unknown): { ok: true; entry: RateCatalogueEntry } | { ok: false; error: string } {
  if (!row || typeof row !== "object") return { ok: false, error: "not an object" };
  const value = row as Record<string, unknown>;
  if (value.awardCode !== "MA000004") return { ok: false, error: "awardCode must be MA000004" };
  if (typeof value.classificationId !== "string" || !value.classificationId.trim()) return { ok: false, error: "classificationId is required" };
  if (value.employmentCategory !== "full_time" && value.employmentCategory !== "part_time" && value.employmentCategory !== "casual") {
    return { ok: false, error: "employmentCategory is not a supported ordinary category" };
  }
  if (typeof value.minimumHourlyCents !== "number" || !Number.isInteger(value.minimumHourlyCents) || value.minimumHourlyCents < 0) {
    return { ok: false, error: "minimumHourlyCents must be a non-negative integer" };
  }
  if (typeof value.casualLoadingBps !== "number" || !Number.isInteger(value.casualLoadingBps) || value.casualLoadingBps < 0) {
    return { ok: false, error: "casualLoadingBps must be a non-negative integer" };
  }
  if (typeof value.effectiveFrom !== "string" || !DATE.test(value.effectiveFrom)) return { ok: false, error: "effectiveFrom must be YYYY-MM-DD" };
  if (value.effectiveTo != null && (typeof value.effectiveTo !== "string" || !DATE.test(value.effectiveTo))) {
    return { ok: false, error: "effectiveTo must be YYYY-MM-DD" };
  }
  if (typeof value.sourceId !== "string" || !value.sourceId.trim()) return { ok: false, error: "sourceId is required" };
  if (typeof value.retrievedAt !== "string" || !value.retrievedAt.trim()) return { ok: false, error: "retrievedAt is required" };
  const review = value.reviewStatus;
  if (review !== "imported" && review !== "awaiting_review" && review !== "validated_for_scope" && review !== "superseded") {
    return { ok: false, error: "reviewStatus is not a known state" };
  }
  return {
    ok: true,
    entry: {
      awardCode: "MA000004",
      classificationId: value.classificationId,
      employmentCategory: value.employmentCategory,
      minimumHourlyCents: value.minimumHourlyCents,
      casualLoadingBps: value.casualLoadingBps,
      effectiveFrom: value.effectiveFrom,
      effectiveTo: typeof value.effectiveTo === "string" ? value.effectiveTo : undefined,
      sourceId: value.sourceId,
      retrievedAt: value.retrievedAt,
      reviewStatus: review,
    },
  };
}
