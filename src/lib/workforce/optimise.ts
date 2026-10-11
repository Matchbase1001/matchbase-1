import type { OptimisationObjective, StaffingShift, WeeklyAvailability, Weekday } from "@/lib/domain/types";
import { WEEKDAYS } from "@/lib/domain/types";
import { coversSlot, formatSlot, slotHours } from "@/lib/domain/time";

/**
 * Workforce Puzzle: choose a group of candidates that collectively covers
 * required shifts within budget and working-hour constraints.
 *
 * The solver is a transparent deterministic heuristic (greedy construction +
 * swap-based local search). It implements the `WorkforceSolver` interface so a
 * MIP/CP solver can replace it without changing callers.
 *
 * Labour-law / award rules are NOT modelled beyond max hours and minimum rest.
 * Every result carries `complianceNote` saying costs and compliance need verification.
 */

export interface WorkforceCandidate {
  id: string;
  name: string;
  availability: WeeklyAvailability;
  maxWeeklyHours: number;
  minWeeklyHours?: number;
  hourlyRate: number;
  skills: string[];
  eligible: boolean;
  eligibilityNote?: string;
}

export interface WorkforcePlanInput {
  shifts: StaffingShift[];
  hiresTarget: number;
  weeklyBudget: number;
  currency: string;
  maxHoursPerWeek: number;
  minRestHours: number;
}

export interface ShiftAssignment {
  shiftId: string;
  candidateId: string;
  hours: number;
  cost: number;
}

export interface ShiftCoverage {
  shiftId: string;
  label: string;
  day: Weekday;
  start: number;
  end: number;
  required: number;
  assigned: string[];
  /** Candidates who could cover this if they confirm unknown availability. */
  pendingConfirmation: string[];
}

export interface CandidateLoad {
  candidateId: string;
  name: string;
  hours: number;
  cost: number;
  shifts: number;
  maxWeeklyHours: number;
  minWeeklyHours?: number;
}

export type PlanStatus = "fully_covered" | "partial_coverage" | "over_budget" | "partial_and_over_budget";

export interface WorkforcePlanResult {
  id: string;
  label: string;
  objective: OptimisationObjective | "fewer_hires";
  candidateIds: string[];
  assignments: ShiftAssignment[];
  coverage: ShiftCoverage[];
  loads: CandidateLoad[];
  seatsRequired: number;
  seatsFilled: number;
  coveragePct: number;
  uncovered: { shiftId: string; label: string; missing: number }[];
  weeklyCost: number;
  budgetVariance: number;
  status: PlanStatus;
  conflicts: string[];
  tradeoffs: string[];
  complianceNote: string;
}

export interface WorkforceSolver {
  solve(plan: WorkforcePlanInput, candidates: WorkforceCandidate[], objective: OptimisationObjective, hires?: number): WorkforcePlanResult;
}

export const COMPLIANCE_NOTE =
  "Costs use the hourly rates shown and exclude penalty rates, overtime, on-costs and award/collective-agreement rules. Verify costs and labour-law compliance before making offers.";

const dayIndex = (d: Weekday) => WEEKDAYS.indexOf(d);

function absoluteStart(s: { day: Weekday; start: number }) {
  return dayIndex(s.day) * 1440 + s.start;
}
function absoluteEnd(s: { day: Weekday; end: number }) {
  return dayIndex(s.day) * 1440 + s.end;
}

function hasSkills(c: WorkforceCandidate, shift: StaffingShift) {
  if (shift.skills.length === 0) return true;
  const have = new Set(c.skills.map((s) => s.toLowerCase()));
  return shift.skills.every((s) => have.has(s.toLowerCase()));
}

export function canWork(c: WorkforceCandidate, shift: StaffingShift): "yes" | "unknown" | "no" {
  if (!c.eligible || !hasSkills(c, shift)) return "no";
  const cov = coversSlot(c.availability, { day: shift.day, start: shift.start, end: shift.end });
  return cov.status === "available" ? "yes" : cov.status === "unknown" ? "unknown" : "no";
}

/** Greedy assignment of shift seats to a fixed set of hires. */
export function assignShifts(plan: WorkforcePlanInput, hires: WorkforceCandidate[]): { assignments: ShiftAssignment[]; coverage: ShiftCoverage[]; conflicts: string[] } {
  const hoursUsed = new Map<string, number>(hires.map((h) => [h.id, 0]));
  const taken = new Map<string, StaffingShift[]>(hires.map((h) => [h.id, []]));
  const assignments: ShiftAssignment[] = [];
  const conflicts: string[] = [];
  const restMinutes = plan.minRestHours * 60;

  const scarcity = (s: StaffingShift) => hires.filter((h) => canWork(h, s) === "yes").length / Math.max(1, s.required);
  const ordered = [...plan.shifts].sort((a, b) => scarcity(a) - scarcity(b) || absoluteStart(a) - absoluteStart(b));

  const coverage = new Map<string, ShiftCoverage>(
    plan.shifts.map((s) => [
      s.id,
      {
        shiftId: s.id,
        label: s.label || formatSlot(s),
        day: s.day,
        start: s.start,
        end: s.end,
        required: s.required,
        assigned: [],
        pendingConfirmation: [],
      },
    ]),
  );

  for (const shift of ordered) {
    const hrs = slotHours(shift);
    const cov = coverage.get(shift.id)!;
    for (let seat = 0; seat < shift.required; seat++) {
      const options = hires.filter((h) => {
        if (cov.assigned.includes(h.id)) return false;
        if (canWork(h, shift) !== "yes") return false;
        const cap = Math.min(plan.maxHoursPerWeek, h.maxWeeklyHours);
        if ((hoursUsed.get(h.id) ?? 0) + hrs > cap) return false;
        const s0 = absoluteStart(shift);
        const e0 = absoluteEnd(shift);
        return (taken.get(h.id) ?? []).every((t) => {
          const s1 = absoluteStart(t);
          const e1 = absoluteEnd(t);
          if (s0 < e1 && s1 < e0) return false; // overlap
          const gap = s0 >= e1 ? s0 - e1 : s1 - e0;
          return gap >= restMinutes;
        });
      });
      if (options.length === 0) break;
      options.sort((a, b) => {
        const aBelow = (a.minWeeklyHours ?? 0) - (hoursUsed.get(a.id) ?? 0);
        const bBelow = (b.minWeeklyHours ?? 0) - (hoursUsed.get(b.id) ?? 0);
        return bBelow - aBelow || a.hourlyRate - b.hourlyRate || a.id.localeCompare(b.id);
      });
      const pick = options[0];
      cov.assigned.push(pick.id);
      hoursUsed.set(pick.id, (hoursUsed.get(pick.id) ?? 0) + hrs);
      taken.get(pick.id)!.push(shift);
      assignments.push({ shiftId: shift.id, candidateId: pick.id, hours: hrs, cost: round2(hrs * pick.hourlyRate) });
    }
    if (cov.assigned.length < shift.required) {
      cov.pendingConfirmation = hires.filter((h) => !cov.assigned.includes(h.id) && canWork(h, shift) === "unknown").map((h) => h.id);
    }
  }

  for (const h of hires) {
    const used = hoursUsed.get(h.id) ?? 0;
    if (h.minWeeklyHours && used < h.minWeeklyHours) {
      conflicts.push(`${h.name} would receive ${used}h, below their preferred minimum of ${h.minWeeklyHours}h.`);
    }
    if (used === 0) conflicts.push(`${h.name} is not assigned any shifts in this plan.`);
  }

  return { assignments, coverage: plan.shifts.map((s) => coverage.get(s.id)!), conflicts };
}

function evaluate(plan: WorkforcePlanInput, hires: WorkforceCandidate[], objective: OptimisationObjective | "fewer_hires", label: string): WorkforcePlanResult {
  const { assignments, coverage, conflicts } = assignShifts(plan, hires);
  const seatsRequired = plan.shifts.reduce((s, x) => s + x.required, 0);
  const seatsFilled = coverage.reduce((s, c) => s + c.assigned.length, 0);
  const weeklyCost = round2(assignments.reduce((s, a) => s + a.cost, 0));
  const uncovered = coverage.filter((c) => c.assigned.length < c.required).map((c) => ({ shiftId: c.shiftId, label: c.label, missing: c.required - c.assigned.length }));
  const over = weeklyCost > plan.weeklyBudget;
  const partial = uncovered.length > 0;
  const status: PlanStatus = partial && over ? "partial_and_over_budget" : partial ? "partial_coverage" : over ? "over_budget" : "fully_covered";

  const loads: CandidateLoad[] = hires.map((h) => {
    const mine = assignments.filter((a) => a.candidateId === h.id);
    return {
      candidateId: h.id,
      name: h.name,
      hours: round2(mine.reduce((s, a) => s + a.hours, 0)),
      cost: round2(mine.reduce((s, a) => s + a.cost, 0)),
      shifts: mine.length,
      maxWeeklyHours: Math.min(plan.maxHoursPerWeek, h.maxWeeklyHours),
      minWeeklyHours: h.minWeeklyHours,
    };
  });

  const tradeoffs: string[] = [];
  if (partial) {
    const pending = coverage.filter((c) => c.pendingConfirmation.length > 0);
    tradeoffs.push(`${uncovered.reduce((s, u) => s + u.missing, 0)} shift seat(s) uncovered${pending.length ? `; ${pending.length} could be covered if candidates confirm availability` : ""}.`);
  }
  if (over) tradeoffs.push(`Exceeds the weekly labour budget by ${fmt(plan.currency, weeklyCost - plan.weeklyBudget)}.`);
  else tradeoffs.push(`${fmt(plan.currency, plan.weeklyBudget - weeklyCost)} under the weekly labour budget.`);
  if (hires.length < plan.hiresTarget) tradeoffs.push(`Uses ${hires.length} hires instead of the ${plan.hiresTarget} planned.`);

  return {
    id: `${objective}-${hires
      .map((h) => h.id)
      .sort()
      .join(".")}`,
    label,
    objective,
    candidateIds: hires.map((h) => h.id),
    assignments,
    coverage,
    loads,
    seatsRequired,
    seatsFilled,
    coveragePct: seatsRequired ? Math.round((seatsFilled / seatsRequired) * 100) : 100,
    uncovered,
    weeklyCost,
    budgetVariance: round2(plan.weeklyBudget - weeklyCost),
    status,
    conflicts,
    tradeoffs,
    complianceNote: COMPLIANCE_NOTE,
  };
}

function score(r: WorkforcePlanResult, plan: WorkforcePlanInput, objective: OptimisationObjective | "fewer_hires"): number {
  const coveredHours = r.assignments.reduce((s, a) => s + a.hours, 0);
  const overBudget = Math.max(0, r.weeklyCost - plan.weeklyBudget);
  const underMin = r.loads.reduce((s, l) => s + Math.max(0, (l.minWeeklyHours ?? 0) - l.hours), 0);
  switch (objective) {
    case "max_coverage":
    case "fewer_hires":
      return coveredHours * 1000 - overBudget * 5 - r.weeklyCost * 0.01 - underMin * 2;
    case "min_cost":
      return coveredHours * 100 - overBudget * 50 - r.weeklyCost * 1 - underMin;
    case "balanced":
      return coveredHours * 400 - overBudget * 20 - r.weeklyCost * 0.3 - underMin * 10;
  }
}

export const heuristicSolver: WorkforceSolver = {
  solve(plan, candidates, objective, hires = plan.hiresTarget) {
    return search(plan, candidates, objective, hires, objectiveLabel(objective));
  },
};

function objectiveLabel(o: OptimisationObjective | "fewer_hires") {
  return { max_coverage: "Maximum coverage", min_cost: "Lowest cost", balanced: "Balanced", fewer_hires: "Fewer hires" }[o];
}

function search(
  plan: WorkforcePlanInput,
  candidates: WorkforceCandidate[],
  objective: OptimisationObjective | "fewer_hires",
  hires: number,
  label: string,
  exclude: Set<string> = new Set(),
): WorkforcePlanResult {
  const pool = candidates
    .filter((c) => c.eligible && !exclude.has(c.id))
    .map((c) => ({ c, potential: plan.shifts.filter((s) => canWork(c, s) === "yes").reduce((t, s) => t + slotHours(s), 0) }))
    .filter((x) => x.potential > 0)
    .sort((a, b) => b.potential - a.potential || a.c.hourlyRate - b.c.hourlyRate || a.c.id.localeCompare(b.c.id))
    .slice(0, 40)
    .map((x) => x.c);

  let selected: WorkforceCandidate[] = [];
  let best = evaluate(plan, selected, objective, label);
  let bestScore = score(best, plan, objective);

  // Greedy construction.
  while (selected.length < hires) {
    let bestAdd: { c: WorkforceCandidate; r: WorkforcePlanResult; s: number } | null = null;
    for (const c of pool) {
      if (selected.some((s) => s.id === c.id)) continue;
      const r = evaluate(plan, [...selected, c], objective, label);
      const s = score(r, plan, objective);
      if (!bestAdd || s > bestAdd.s) bestAdd = { c, r, s };
    }
    if (!bestAdd || bestAdd.s <= bestScore) break;
    selected = [...selected, bestAdd.c];
    best = bestAdd.r;
    bestScore = bestAdd.s;
  }

  // Local search: swap one selected candidate for one outside the selection.
  for (let iter = 0; iter < 3; iter++) {
    let improved = false;
    for (let i = 0; i < selected.length; i++) {
      for (const c of pool) {
        if (selected.some((s) => s.id === c.id)) continue;
        const trial = [...selected];
        trial[i] = c;
        const r = evaluate(plan, trial, objective, label);
        const s = score(r, plan, objective);
        if (s > bestScore + 1e-6) {
          selected = trial;
          best = r;
          bestScore = s;
          improved = true;
        }
      }
    }
    if (!improved) break;
  }

  return best;
}

/** Recommended plan plus distinct alternatives for comparison. */
export function generateAlternatives(plan: WorkforcePlanInput, candidates: WorkforceCandidate[]): WorkforcePlanResult[] {
  const results: WorkforcePlanResult[] = [];
  const seen = new Set<string>();
  const push = (r: WorkforcePlanResult) => {
    const key = [...r.candidateIds].sort().join(".");
    if (seen.has(key) || r.candidateIds.length === 0) return;
    seen.add(key);
    results.push(r);
  };

  const primary = search(plan, candidates, "max_coverage", plan.hiresTarget, "Recommended: maximum coverage");
  push(primary);
  push(search(plan, candidates, "balanced", plan.hiresTarget, "Balanced cost and coverage"));
  push(search(plan, candidates, "min_cost", plan.hiresTarget, "Lowest cost"));
  if (plan.hiresTarget > 1) {
    push(search(plan, candidates, "fewer_hires", plan.hiresTarget - 1, `Fewer hires (${plan.hiresTarget - 1})`));
  }
  // Resilience: when the primary plan concentrates hours on fewer people than planned, offer a
  // roster that spreads the same shifts across the planned headcount (more cover for absences).
  if (primary.candidateIds.length < plan.hiresTarget) {
    const seatHours = plan.shifts.reduce((s, x) => s + slotHours(x) * x.required, 0);
    const longest = Math.max(...plan.shifts.map((s) => slotHours(s)));
    const cap = Math.min(plan.maxHoursPerWeek, Math.max(longest, Math.ceil((seatHours / plan.hiresTarget) * 1.4)));
    if (cap < plan.maxHoursPerWeek) {
      const spread = search({ ...plan, maxHoursPerWeek: cap }, candidates, "max_coverage", plan.hiresTarget, `Spread roster (max ${cap}h each)`);
      spread.tradeoffs.push(`Caps each person at ${cap}h so more people share the roster; more onboarding, but less reliance on any one person.`);
      push(spread);
    }
  }
  // Diversity: exclude the most-loaded hire of the primary plan to show a genuinely different team.
  const anchor = [...primary.loads].sort((a, b) => b.hours - a.hours)[0];
  if (anchor) {
    push(search(plan, candidates, "max_coverage", plan.hiresTarget, `Alternative team (without ${anchor.name})`, new Set([anchor.candidateId])));
  }
  return results;
}

/** For each shift, how many candidates in a pool could work it. Used by the simulator. */
export function shiftAvailabilityCounts(shifts: StaffingShift[], candidates: WorkforceCandidate[]): { shiftId: string; label: string; required: number; available: number; unknown: number }[] {
  return shifts.map((s) => {
    let available = 0;
    let unknown = 0;
    for (const c of candidates) {
      const r = canWork(c, s);
      if (r === "yes") available++;
      else if (r === "unknown") unknown++;
    }
    return { shiftId: s.id, label: s.label || formatSlot(s), required: s.required, available, unknown };
  });
}

/** Validates a staffing plan definition before optimisation. */
export function validatePlan(plan: WorkforcePlanInput): string[] {
  const errors: string[] = [];
  if (plan.shifts.length === 0) errors.push("Add at least one shift.");
  for (const s of plan.shifts) {
    if (s.end <= s.start) errors.push(`${s.label || formatSlot(s)}: finish time must be after start time.`);
    if (s.required < 1) errors.push(`${s.label || formatSlot(s)}: at least one person is required.`);
  }
  if (plan.hiresTarget < 1) errors.push("Number of hires must be at least 1.");
  if (plan.maxHoursPerWeek <= 0) errors.push("Maximum weekly hours must be positive.");
  if (plan.weeklyBudget < 0) errors.push("Budget cannot be negative.");
  if (plan.minRestHours < 0 || plan.minRestHours > 24) errors.push("Minimum rest must be between 0 and 24 hours.");
  return errors;
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

function fmt(currency: string, n: number) {
  return new Intl.NumberFormat("en", { style: "currency", currency, maximumFractionDigits: 0 }).format(n);
}
