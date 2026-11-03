import type { EssentialOutcome } from "@/lib/domain/types";
import { compareHoursFitStatus, type HoursFitStatus } from "./hours-fit";

/**
 * Candidate ranking order (versioned choice): the canonical score is the
 * integer 0–100 fit index produced by the matching engine
 * (`preferenceScore`, SCORE_MODEL below). Ranking is:
 *   1. hard eligibility/visibility tier (applied by callers first),
 *   2. essential outcome tier — meets, needs review, unknown evidence, not met,
 *   3. canonical score DESCENDING — payment never changes the score,
 *   4. active paid priority ONLY among exactly equal scores,
 *   5. hours fit when both sides shared it (aligned before unknown before mismatch),
 *   6. the caller's existing secondary criteria / stable order.
 * An 86 with paid priority ranks above other 86s but below every 87.
 * The score is preference alignment, not a hiring probability.
 */
export const SCORE_MODEL = "canonical_integer_0_100_v1";

/** Essentials first; unknown evidence stays above confirmed not-met, never treated as failure for ranking alone. */
export const ESSENTIAL_RANK: Record<EssentialOutcome, number> = {
  meets: 0,
  needs_review: 1,
  insufficient_info: 2,
  does_not_meet: 3,
};

export function compareEssentialTier(a: EssentialOutcome, b: EssentialOutcome): number {
  return ESSENTIAL_RANK[a] - ESSENTIAL_RANK[b];
}

export function compareScoreThenPromotion(aScore: number | null, aPromoted: boolean, bScore: number | null, bPromoted: boolean): number {
  const a = aScore ?? -1, b = bScore ?? -1;
  if (b !== a) return b - a;
  if (aPromoted !== bPromoted) return aPromoted ? -1 : 1;
  return 0;
}

/** Vacancy-specific marketplace order once visibility filters have been applied. */
export function compareVacancyRank(a: {
  essential: EssentialOutcome;
  preferenceScore: number | null;
  promoted: boolean;
  hoursFit: HoursFitStatus;
  profileUpdatedAt: string;
}, b: {
  essential: EssentialOutcome;
  preferenceScore: number | null;
  promoted: boolean;
  hoursFit: HoursFitStatus;
  profileUpdatedAt: string;
}): number {
  return (
    compareEssentialTier(a.essential, b.essential) ||
    compareScoreThenPromotion(a.preferenceScore, a.promoted, b.preferenceScore, b.promoted) ||
    compareHoursFitStatus(a.hoursFit, b.hoursFit) ||
    b.profileUpdatedAt.localeCompare(a.profileUpdatedAt)
  );
}
