import { intervalMs, mergeIntervals, overlaps, type InstantInterval } from "./intervals";

/**
 * "Fill these hours" planner. Deterministic greedy marginal-coverage
 * heuristic (disclosed: not globally optimal). A person's contribution is
 * only ever the exact intersection with still-uncovered demand — hours are
 * never double-counted. Ranking signals are coverage, eligibility and
 * preference fit only; never protected characteristics or finances.
 */
export interface PlannerDemand extends InstantInterval { required: number }
export interface PlannerPerson {
  id: string;
  name: string;
  kind: "internal" | "candidate";
  status: "eligible_full" | "eligible_partial" | "needs_confirmation" | "unverified" | "unavailable";
  coveredIntervals: InstantInterval[];
  preferenceFit?: string;
}

export interface PlanContribution { personId: string; name: string; kind: PlannerPerson["kind"]; intervals: InstantInterval[]; minutes: number; contingent: boolean }
export interface CoverPlan {
  contributions: PlanContribution[];
  coveredWorkerMinutes: number;
  remaining: { interval: InstantInterval; missing: number }[];
  remainingWorkerMinutes: number;
  /** Plain-language reason this combination beats the best single person. */
  why: string;
}

/** Expand demand into required-person intervals: each missing person is a separate demand layer. */
function demandLayers(demand: PlannerDemand[]): InstantInterval[] {
  const layers: InstantInterval[] = [];
  for (const d of demand) for (let i = 0; i < d.required; i++) layers.push({ startsAt: d.startsAt, endsAt: d.endsAt });
  return layers;
}

function subtractAll(layers: InstantInterval[], cover: InstantInterval[]): InstantInterval[] {
  let out = layers;
  for (const c of mergeIntervals(cover)) {
    const next: InstantInterval[] = [];
    for (const l of out) {
      if (!overlaps(l, c)) { next.push(l); continue; }
      if (new Date(c.startsAt) > new Date(l.startsAt)) next.push({ startsAt: l.startsAt, endsAt: c.startsAt });
      if (new Date(c.endsAt) < new Date(l.endsAt)) next.push({ startsAt: c.endsAt, endsAt: l.endsAt });
    }
    out = next;
  }
  return out.filter((l) => intervalMs(l) > 0);
}

const minutesIn = (layers: InstantInterval[], cover: InstantInterval[]) =>
  layers.reduce((acc, l) => acc + mergeIntervals(cover.filter((c) => overlaps(c, l)).map((c) => ({ startsAt: new Date(Math.max(new Date(c.startsAt).getTime(), new Date(l.startsAt).getTime())).toISOString(), endsAt: new Date(Math.min(new Date(c.endsAt).getTime(), new Date(l.endsAt).getTime())).toISOString() }))).reduce((a, i) => a + intervalMs(i), 0) / 60_000, 0);

export function buildCoverPlans(demand: PlannerDemand[], people: PlannerPerson[], maxPeople = 4): { best: CoverPlan; alternatives: CoverPlan[] } {
  const totalWorkerMinutes = demand.reduce((a, d) => a + (intervalMs(d) / 60_000) * d.required, 0);
  const usable = people.filter((p) => p.status !== "unavailable" && p.coveredIntervals.length);

  const evaluate = (chosen: PlannerPerson[]): CoverPlan => {
    let remaining = demandLayers(demand);
    const contributions: PlanContribution[] = [];
    for (const p of chosen) {
      const mins = minutesIn(remaining, p.coveredIntervals);
      const used = remaining.flatMap((l) => mergeIntervals(p.coveredIntervals.filter((c) => overlaps(c, l)).map((c) => ({ startsAt: new Date(Math.max(new Date(c.startsAt).getTime(), new Date(l.startsAt).getTime())).toISOString(), endsAt: new Date(Math.min(new Date(c.endsAt).getTime(), new Date(l.endsAt).getTime())).toISOString() }))));
      if (mins > 0) contributions.push({ personId: p.id, name: p.name, kind: p.kind, intervals: used, minutes: mins, contingent: p.status === "needs_confirmation" || p.status === "unverified" });
      remaining = subtractAll(remaining, p.coveredIntervals);
    }
    const coveredWorkerMinutes = totalWorkerMinutes - remaining.reduce((a, l) => a + intervalMs(l) / 60_000, 0);
    // Rebuild remaining segments with missing counts per original demand interval.
    const rem = demand.map((d) => {
      const layersLeft = remaining.filter((l) => overlaps(l, d)).length;
      return { interval: { startsAt: d.startsAt, endsAt: d.endsAt }, missing: layersLeft };
    }).filter((r) => r.missing > 0);
    const bestSingle = Math.max(0, ...usable.map((p) => minutesIn(demandLayers(demand), p.coveredIntervals)));
    return {
      contributions, coveredWorkerMinutes, remaining: rem, remainingWorkerMinutes: totalWorkerMinutes - coveredWorkerMinutes,
      why: chosen.length > 1 && coveredWorkerMinutes > bestSingle
        ? `Together they remove ${Math.round(coveredWorkerMinutes)} uncovered worker-minutes — more than the best single person (${Math.round(bestSingle)}) — because their available intervals complement each other.`
        : "This is the strongest single available option; no combination adds more coverage.",
    };
  };

  // Greedy: repeatedly add the person removing the most still-uncovered minutes (internal first on ties).
  const chosen: PlannerPerson[] = [];
  let remaining = demandLayers(demand);
  const pool = [...usable];
  while (chosen.length < maxPeople) {
    let bestP: PlannerPerson | undefined, bestGain = 0;
    for (const p of pool) {
      const gain = minutesIn(remaining, p.coveredIntervals);
      const tie = p.kind === "internal" ? 0.001 : 0;
      if (gain + tie > bestGain) { bestGain = gain; bestP = p; }
    }
    if (!bestP || bestGain <= 0) break;
    chosen.push(bestP);
    pool.splice(pool.indexOf(bestP), 1);
    remaining = subtractAll(remaining, bestP.coveredIntervals);
  }
  const best = evaluate(chosen);
  const alternatives: CoverPlan[] = [];
  const bestSinglePerson = [...usable].sort((a, b) => minutesIn(demandLayers(demand), b.coveredIntervals) - minutesIn(demandLayers(demand), a.coveredIntervals))[0];
  if (bestSinglePerson && !chosen.every((c) => c.id === bestSinglePerson.id)) alternatives.push(evaluate([bestSinglePerson]));
  const internalOnly = chosen.filter((c) => c.kind === "internal");
  if (internalOnly.length && internalOnly.length !== chosen.length) alternatives.push(evaluate(internalOnly));
  return { best, alternatives };
}
