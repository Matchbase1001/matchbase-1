import { intervalMs, mergeIntervals, overlaps, type InstantInterval } from "./intervals";

/**
 * "Fill these hours" planner — POTENTIAL cover only. Nothing returned here is
 * confirmed operational staffing: proposals, acceptances and candidate
 * suggestions stay contingent until the assignment workflow confirms them.
 *
 * Accounting is exact segmented headcount/capacity: time is split into atomic
 * micro-segments at every demand AND person-interval boundary (overlapping
 * demand accumulates headcount), and one person contributes at most ONE
 * simultaneous worker to any instant. Unavailable intervals (breaks, leave)
 * are removed from a person's covered time first. Deterministic greedy
 * marginal heuristic — disclosed: not globally optimal; no product cap on
 * the number of people in a plan.
 */
export interface PlannerDemand extends InstantInterval { required: number }
export interface PlannerPerson {
  id: string;
  name: string;
  kind: "internal" | "candidate";
  status: "eligible_full" | "eligible_partial" | "needs_confirmation" | "unverified" | "unavailable";
  coveredIntervals: InstantInterval[];
  /** Breaks/leave inside covered time: never counted as covered. */
  unavailableIntervals?: InstantInterval[];
  /**
   * Time this person is already counted in the staffing baseline
   * (confirmed, accepted, or proposed on this demand). Subtracted before
   * any marginal gain, so an existing assignment adds zero extra capacity.
   * A genuine extension is only the part of coveredIntervals outside this set.
   */
  baselineIntervals?: InstantInterval[];
  preferenceFit?: string;
}

export interface PlanContribution { personId: string; name: string; kind: PlannerPerson["kind"]; intervals: InstantInterval[]; minutes: number; contingent: boolean }
export interface CoverPlan {
  /** These plans are always potential cover, never confirmed staffing. */
  planKind: "potential";
  contributions: PlanContribution[];
  /** Potential worker-minutes this combination would remove if everyone confirms. */
  coveredWorkerMinutes: number;
  /** True uncovered segments after the plan (exact intervals + missing counts). */
  remaining: { interval: InstantInterval; missing: number }[];
  remainingWorkerMinutes: number;
  /** Why this combination beats the best single person, in plain language. */
  why: string;
  /** Disclosure: greedy heuristic, plus how many people were considered. */
  method: string;
}

function subtractIntervals(base: InstantInterval[], cuts: InstantInterval[]): InstantInterval[] {
  let out = mergeIntervals(base);
  for (const c of mergeIntervals(cuts)) {
    const next: InstantInterval[] = [];
    for (const l of out) {
      if (!overlaps(l, c)) { next.push(l); continue; }
      if (new Date(c.startsAt) > new Date(l.startsAt)) next.push({ startsAt: l.startsAt, endsAt: c.startsAt });
      if (new Date(c.endsAt) < new Date(l.endsAt)) next.push({ startsAt: c.endsAt, endsAt: l.endsAt });
    }
    out = next;
  }
  return out.filter((i) => intervalMs(i) > 0);
}

const effective = (p: PlannerPerson) =>
  subtractIntervals(p.coveredIntervals, [...(p.unavailableIntervals ?? []), ...(p.baselineIntervals ?? [])]);

/** Parts of `wanted` that are not already inside `baseline`. Used for extensions and retry checks. */
export function intervalsBeyondBaseline(wanted: InstantInterval[], baseline: InstantInterval[]): InstantInterval[] {
  return subtractIntervals(wanted, baseline);
}

interface Micro { startsAt: number; endsAt: number; required: number; assigned: number }

/** Atomic micro-segments across demand and (optionally) people's effective intervals. */
function microSegments(demand: PlannerDemand[], people: PlannerPerson[]): Micro[] {
  const bounds = new Set<number>();
  for (const d of demand) { bounds.add(new Date(d.startsAt).getTime()); bounds.add(new Date(d.endsAt).getTime()); }
  for (const p of people) for (const i of effective(p)) { bounds.add(new Date(i.startsAt).getTime()); bounds.add(new Date(i.endsAt).getTime()); }
  const sorted = [...bounds].sort((a, b) => a - b);
  const out: Micro[] = [];
  for (let i = 0; i + 1 < sorted.length; i++) {
    const s = sorted[i]!, e = sorted[i + 1]!;
    if (e <= s) continue;
    const required = demand.filter((d) => new Date(d.startsAt).getTime() <= s && new Date(d.endsAt).getTime() >= e).reduce((a, d) => a + d.required, 0);
    if (required > 0) out.push({ startsAt: s, endsAt: e, required, assigned: 0 });
  }
  return out;
}

const covers = (p: PlannerPerson, m: Micro) => effective(p).some((c) => new Date(c.startsAt).getTime() <= m.startsAt && new Date(c.endsAt).getTime() >= m.endsAt);
const microMinutes = (m: Micro) => (m.endsAt - m.startsAt) / 60_000;

/** Marginal worker-minutes a person adds given current counts (never above required, never twice at one instant). */
function marginalGain(p: PlannerPerson, micros: Micro[]): number {
  let gain = 0;
  for (const m of micros) if (m.assigned < m.required && covers(p, m)) gain += microMinutes(m);
  return gain;
}

function evaluate(chosen: PlannerPerson[], demand: PlannerDemand[], usable: PlannerPerson[]): CoverPlan {
  const micros = microSegments(demand, chosen);
  const totalWorkerMinutes = micros.reduce((a, m) => a + microMinutes(m) * m.required, 0);
  const contributions: PlanContribution[] = [];
  for (const p of chosen) {
    const used: InstantInterval[] = [];
    let minutes = 0;
    for (const m of micros) {
      if (m.assigned >= m.required || !covers(p, m)) continue;
      used.push({ startsAt: new Date(m.startsAt).toISOString(), endsAt: new Date(m.endsAt).toISOString() });
      minutes += microMinutes(m);
      m.assigned += 1;
    }
    if (minutes > 0) contributions.push({ personId: p.id, name: p.name, kind: p.kind, intervals: mergeIntervals(used), minutes, contingent: p.status === "needs_confirmation" || p.status === "unverified" || p.kind === "candidate" });
  }
  const remaining: { interval: InstantInterval; missing: number }[] = [];
  let remainingWorkerMinutes = 0;
  for (const m of micros) {
    if (m.assigned >= m.required) continue;
    const missing = m.required - m.assigned;
    remainingWorkerMinutes += microMinutes(m) * missing;
    const last = remaining.at(-1);
    if (last && last.missing === missing && new Date(last.interval.endsAt).getTime() === m.startsAt) last.interval.endsAt = new Date(m.endsAt).toISOString();
    else remaining.push({ interval: { startsAt: new Date(m.startsAt).toISOString(), endsAt: new Date(m.endsAt).toISOString() }, missing });
  }
  const coveredWorkerMinutes = totalWorkerMinutes - remainingWorkerMinutes;
  const bestSingle = Math.max(0, ...usable.map((p) => marginalGain(p, microSegments(demand, [p]))));
  return {
    planKind: "potential",
    contributions, coveredWorkerMinutes, remaining, remainingWorkerMinutes,
    why: contributions.length > 1 && coveredWorkerMinutes > bestSingle
      ? `Together they remove ${Math.round(coveredWorkerMinutes)} uncovered worker-minutes — more than the best single person (${Math.round(bestSingle)}) — because their available intervals complement each other.`
      : "This is the strongest single available option; no combination adds more coverage.",
    method: `Internal-first policy: existing staff are exhausted before any external candidate is added. Within each group, selection is greedy by uncovered minutes added. Heuristic — not a guaranteed global optimum. Potential cover only: nothing is staffed until proposals are accepted and confirmed.`,
  };
}

export function buildCoverPlans(demand: PlannerDemand[], people: PlannerPerson[]): { best: CoverPlan; alternatives: CoverPlan[] } {
  const usable = people.filter((p) => p.status !== "unavailable" && effective(p).length > 0);
  const micros = microSegments(demand, usable);
  const chosen: PlannerPerson[] = [];
  const pickFrom = (pool: PlannerPerson[]) => {
    for (;;) {
      let bestP: PlannerPerson | undefined, bestGain = 0;
      for (const p of pool) {
        const gain = marginalGain(p, micros);
        if (gain > bestGain) { bestGain = gain; bestP = p; }
      }
      if (!bestP || bestGain <= 0) break;
      chosen.push(bestP);
      pool.splice(pool.indexOf(bestP), 1);
      for (const m of micros) if (m.assigned < m.required && covers(bestP, m)) m.assigned += 1;
    }
  };
  pickFrom(usable.filter((p) => p.kind === "internal"));
  pickFrom(usable.filter((p) => p.kind !== "internal"));
  const best = evaluate(chosen, demand, usable);
  const alternatives: CoverPlan[] = [];
  const ranked = [...usable].sort((a, b) => marginalGain(b, microSegments(demand, [b])) - marginalGain(a, microSegments(demand, [a])));
  if (ranked[0] && chosen.length !== 1) alternatives.push(evaluate([ranked[0]], demand, usable));
  const internalOnly = chosen.filter((c) => c.kind === "internal");
  if (internalOnly.length && internalOnly.length !== chosen.length) alternatives.push(evaluate(internalOnly, demand, usable));
  return { best, alternatives };
}
