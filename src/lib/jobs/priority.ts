/**
 * Plain priority levels employers choose for each requirement, instead of
 * raw weights. "Must have" is a minimum requirement (applicants who don't
 * meet it are not ranked with those who do; unknown answers get a question,
 * never an automatic rejection). The other three are preferences: the score
 * (0–100) is the weighted share of preferences each applicant meets, so a
 * top priority counts six times a nice-to-have.
 */
import type { Requirement } from "@/lib/domain/types";

export type PriorityLevel = "must" | "top" | "high" | "nice";

export const PRIORITY_LEVELS: { value: PriorityLevel; label: string; short: string; weight: number }[] = [
  { value: "must", label: "Must have", short: "Must", weight: 0 },
  { value: "top", label: "Top priority", short: "Top", weight: 60 },
  { value: "high", label: "Important", short: "Important", weight: 30 },
  { value: "nice", label: "Nice to have", short: "Nice", weight: 10 },
];

export const weightForPriority = (p: PriorityLevel) => PRIORITY_LEVELS.find((l) => l.value === p)!.weight;

/** Closest level for an existing requirement (weights set by hand map to the nearest level). */
export function priorityOf(r: Pick<Requirement, "kind" | "weight">): PriorityLevel {
  if (r.kind === "essential") return "must";
  if (r.weight >= 45) return "top";
  if (r.weight >= 20) return "high";
  return "nice";
}

/** Each preference's share of the score, in percent (rounded), in the given order. */
export function scoreShares(reqs: readonly Pick<Requirement, "kind" | "weight" | "label">[]): { label: string; percent: number }[] {
  const prefs = reqs.filter((r) => r.kind === "preferred" && r.weight > 0);
  const total = prefs.reduce((s, r) => s + r.weight, 0);
  return total ? prefs.map((r) => ({ label: r.label, percent: Math.round((r.weight / total) * 100) })) : [];
}
