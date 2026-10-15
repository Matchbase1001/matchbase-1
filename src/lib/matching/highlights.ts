import type { CriterionResult, MatchResult } from "@/lib/domain/types";

export interface MatchHighlights {
  /** Preferred criteria the person clearly meets, most important first. */
  strengths: string[];
  /** The most important preferred criterion they miss or haven't confirmed yet. */
  gap?: string;
  /** How many other preferred criteria are missed or unconfirmed. */
  moreGaps: number;
}

const byWeight = (a: CriterionResult, b: CriterionResult) => b.weight - a.weight || a.label.localeCompare(b.label);

/** A short, scannable version of a match: a few strengths and the main gap, using requirement names rather than full explanations. */
export function matchHighlights(m: Pick<MatchResult, "criteria">, max = 3): MatchHighlights {
  const preferred = m.criteria.filter((c) => c.kind === "preferred");
  const strengths = preferred
    .filter((c) => c.status === "met" || (c.status === "partial" && c.score >= 0.75))
    .sort(byWeight)
    .slice(0, max)
    .map((c) => c.label);
  const gaps = preferred.filter((c) => c.status === "not_met" || c.status === "unknown" || (c.status === "partial" && c.score < 0.75)).sort(byWeight);
  return { strengths, gap: gaps[0]?.label, moreGaps: Math.max(0, gaps.length - 1) };
}
