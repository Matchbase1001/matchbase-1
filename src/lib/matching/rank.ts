/**
 * Candidate ranking order (versioned choice): the canonical score is the
 * integer 0–100 fit index produced by the matching engine
 * (`preferenceScore`, SCORE_MODEL below). Ranking is:
 *   1. hard eligibility/visibility tier (applied by callers first),
 *   2. canonical score DESCENDING — payment never changes the score,
 *   3. active paid priority ONLY among exactly equal scores,
 *   4. the caller's existing secondary criteria / stable order.
 * An 86 with paid priority ranks above other 86s but below every 87.
 */
export const SCORE_MODEL = "canonical_integer_0_100_v1";

export function compareScoreThenPromotion(aScore: number | null, aPromoted: boolean, bScore: number | null, bPromoted: boolean): number {
  const a = aScore ?? -1, b = bScore ?? -1;
  if (b !== a) return b - a;
  if (aPromoted !== bPromoted) return aPromoted ? -1 : 1;
  return 0;
}
