/**
 * Break entitlements for a confirmed instrument.
 *
 * General Retail Industry Award 2020 (MA000004) clause 16, Table 3, ordinary hours:
 * https://awards.fairwork.gov.au/MA000004.html
 * Rest breaks are paid. Meal breaks are unpaid (minimum 30 minutes).
 * Breaks are not rostered in the first or last hour, a rest break is not
 * combined with a meal break, and a meal break starts before five hours of work.
 *
 * Industry and job title do not select this table. Shiftwork, apprentices,
 * trainees and juniors are not given the ordinary table.
 */

import type { InstrumentConfirmation } from "@/lib/domain/workforce";
import { clampUnpaidMeal, resolveWorkplaceIndustry, spanBreakForIndustry, workplaceIndustryById, type WorkplaceIndustry } from "@/lib/workforce/industry-awards";

export type AwardId = "MA000004" | "MA000009" | "MA000119";

export interface PlannedBreak {
  /** Minutes after the shift starts. */
  startOffsetMinutes: number;
  durationMinutes: number;
  paid: boolean;
  kind: "rest" | "meal";
}

export interface AwardBreakPlan {
  awardId: AwardId | null;
  awardLabel: string;
  /** Why this table was chosen, for the shift form. */
  basis: string;
  breaks: PlannedBreak[];
  paidMinutes: number;
  unpaidMinutes: number;
  /** False when a required break could not be placed. The breaks array is then empty, not a partial plan. */
  complete: boolean;
  /** True only for an unassigned shift. It is not this person's entitlement. */
  provisional: boolean;
  exception: string | null;
}

const RETAIL_LABEL = "General Retail Industry Award (MA000004)";

const ORDINARY_CATEGORIES = new Set(["full_time", "part_time", "casual"]);

export interface Spec {
  durationMinutes: number;
  paid: boolean;
  kind: "rest" | "meal";
  /** Which half of the shift a rest break belongs in. */
  half?: "first" | "second";
}

/** MA000004 Table 3. Hours are the rostered span of the shift. */
export function retailBreakSpecs(shiftMinutes: number): Spec[] {
  if (shiftMinutes < 4 * 60) return [];
  if (shiftMinutes <= 5 * 60) return [{ durationMinutes: 10, paid: true, kind: "rest", half: "first" }];
  if (shiftMinutes < 7 * 60) {
    return [
      { durationMinutes: 10, paid: true, kind: "rest", half: "first" },
      { durationMinutes: 30, paid: false, kind: "meal" },
    ];
  }
  if (shiftMinutes < 10 * 60) {
    return [
      { durationMinutes: 10, paid: true, kind: "rest", half: "first" },
      { durationMinutes: 10, paid: true, kind: "rest", half: "second" },
      { durationMinutes: 30, paid: false, kind: "meal" },
    ];
  }
  return [
    { durationMinutes: 10, paid: true, kind: "rest", half: "first" },
    { durationMinutes: 10, paid: true, kind: "rest", half: "second" },
    { durationMinutes: 30, paid: false, kind: "meal" },
    { durationMinutes: 30, paid: false, kind: "meal" },
  ];
}

/**
 * Break table for the workplace's industry award, as a list to place in the shift.
 * MA000004 clause 16 Table 3, MA000009 clause 16 Table 2, MA000119 clause 16 Table 2.
 * The MA000009 5–6 hour meal is elective, so it is not planned.
 */
export function industryBreakSpecs(industry: WorkplaceIndustry | null, shiftMinutes: number, mealMinutes?: number | null): Spec[] {
  if (!industry?.awardId) return [];
  if (industry.awardId === "MA000004") {
    const meal = clampUnpaidMeal(industry, mealMinutes);
    return retailBreakSpecs(shiftMinutes).map((spec) => (spec.kind === "meal" ? { ...spec, durationMinutes: meal } : spec));
  }
  const meal: Spec = { durationMinutes: 30, paid: false, kind: "meal" };
  const rest = (half: "first" | "second"): Spec => ({ durationMinutes: 20, paid: true, kind: "rest", half });
  if (industry.awardId === "MA000009") {
    if (shiftMinutes <= 6 * 60) return [];
    if (shiftMinutes <= 8 * 60) return [meal];
    if (shiftMinutes <= 10 * 60) return [meal, rest("second")];
    return [meal, rest("first"), rest("second")];
  }
  if (shiftMinutes < 5 * 60) return [];
  if (shiftMinutes <= 10 * 60) return [meal];
  return [meal, rest("first"), rest("second")];
}

/** Not combined: breaks must not overlap or abut. No extra spacing interval is added. */
function conflicts(placed: PlannedBreak[], start: number, duration: number) {
  const end = start + duration;
  return placed.some((p) => start <= p.startOffsetMinutes + p.durationMinutes && end >= p.startOffsetMinutes);
}

function tryPlace(placed: PlannedBreak[], start: number, spec: Spec, earliest: number, latestEnd: number): boolean {
  if (start < earliest || start + spec.durationMinutes > latestEnd) return false;
  if (conflicts(placed, start, spec.durationMinutes)) return false;
  placed.push({
    startOffsetMinutes: start,
    durationMinutes: spec.durationMinutes,
    paid: spec.paid,
    kind: spec.kind,
  });
  return true;
}

function scan(placed: PlannedBreak[], spec: Spec, from: number, to: number, preferred: number, earliest: number, latestEnd: number) {
  const start = Math.max(from, Math.min(preferred, to));
  if (tryPlace(placed, start, spec, earliest, latestEnd)) return;
  for (let delta = 5; delta <= Math.max(to - from, 0); delta += 5) {
    if (tryPlace(placed, start - delta, spec, earliest, latestEnd)) return;
    if (tryPlace(placed, start + delta, spec, earliest, latestEnd)) return;
  }
}

export interface BreakPlacementResult {
  ok: boolean;
  breaks: PlannedBreak[];
  required: number;
  missing: number;
  reason: string | null;
}

/**
 * Place Table 3 breaks. `bounds` is for tests that need a window too small to hold a required break.
 * A failed placement returns no breaks, so a partial list cannot be treated as the entitlement.
 */
export function placeRetailBreaksChecked(
  shiftMinutes: number,
  bounds?: { earliest: number; latestEnd: number },
): BreakPlacementResult {
  return placeBreaksChecked(retailBreakSpecs(shiftMinutes), shiftMinutes, bounds);
}

/** Round a preferred start to the quarter hour so planned breaks land on readable times. */
function quarter(minutes: number) {
  return Math.round(minutes / 15) * 15;
}

/** Place any break table inside the shift: not in the first or last hour, not combined, first meal before five hours. */
export function placeBreaksChecked(
  specs: Spec[],
  shiftMinutes: number,
  bounds?: { earliest: number; latestEnd: number },
): BreakPlacementResult {
  if (!specs.length) return { ok: true, breaks: [], required: 0, missing: 0, reason: null };
  const earliest = bounds?.earliest ?? 60;
  const latestEnd = bounds?.latestEnd ?? shiftMinutes - 60;
  const placed: PlannedBreak[] = [];
  if (latestEnd - earliest >= 10) {
    const meals = specs.filter((s) => s.kind === "meal");
    meals.forEach((meal, index) => {
      const maxStart = Math.min(latestEnd - meal.durationMinutes, index === 0 ? 5 * 60 - meal.durationMinutes : latestEnd - meal.durationMinutes);
      const preferred = quarter(index === 0 ? shiftMinutes * 0.45 : shiftMinutes * 0.72);
      scan(placed, meal, earliest, Math.max(earliest, maxStart), preferred, earliest, latestEnd);
    });

    for (const rest of specs.filter((s) => s.kind === "rest")) {
      const mid = Math.floor(shiftMinutes / 2);
      const from = rest.half === "second" ? Math.max(earliest, mid) : earliest;
      const to = rest.half === "first" ? Math.min(latestEnd - rest.durationMinutes, mid - rest.durationMinutes) : latestEnd - rest.durationMinutes;
      const preferred = quarter(rest.half === "second" ? shiftMinutes * 0.75 : shiftMinutes * 0.28);
      scan(placed, rest, from, Math.max(from, to), preferred, earliest, latestEnd);
    }
  }
  const missing = specs.length - placed.length;
  if (missing > 0) {
    return {
      ok: false,
      breaks: [],
      required: specs.length,
      missing,
      reason: `Could not place ${missing} of ${specs.length} required breaks inside the shift without putting one in the first or last hour or combining a rest with a meal. Shorten the shift or change the times, then plan again.`,
    };
  }
  return {
    ok: true,
    breaks: placed.sort((a, b) => a.startOffsetMinutes - b.startOffsetMinutes),
    required: specs.length,
    missing: 0,
    reason: null,
  };
}

/** Place Table 3 breaks inside the shift under clause 16.5. Returns [] when placement is incomplete. */
export function placeRetailBreaks(shiftMinutes: number): PlannedBreak[] {
  return placeRetailBreaksChecked(shiftMinutes).breaks;
}

function emptyPlan(basis: string, provisional: boolean): AwardBreakPlan {
  return {
    awardId: null,
    awardLabel: "No award break table",
    basis,
    breaks: [],
    paidMinutes: 0,
    unpaidMinutes: 0,
    complete: true,
    provisional,
    exception: null,
  };
}

function ordinaryRetailConfirmed(confirmation: InstrumentConfirmation | null | undefined, onDate?: string): boolean {
  if (!confirmation || confirmation.reviewStatus !== "confirmed") return false;
  if (onDate && confirmation.effectiveFrom > onDate) return false;
  if (confirmation.kind !== "modern_award" || confirmation.awardCode !== "MA000004") return false;
  if (confirmation.shiftwork) return false;
  return ORDINARY_CATEGORIES.has(confirmation.employmentCategory ?? "");
}

export function planAwardBreaks(input: {
  shiftMinutes: number;
  confirmation?: InstrumentConfirmation | null;
  assigned?: boolean;
  /** Ignored. Coverage is not inferred from a sector name or a job title. */
  industry?: string;
  roleTitle?: string;
  /** Calendar date of the shift. A confirmation that starts later is not applied. */
  onDate?: string;
  /** The workplace's chosen industry. Used when the person has no confirmed arrangement in force. */
  workplaceIndustry?: WorkplaceIndustry | null;
  /** Owner's unpaid meal length, inside the award's range. */
  unpaidMealMinutes?: number | null;
}): AwardBreakPlan {
  const confirmation = input.confirmation ?? null;
  const inForce = Boolean(
    confirmation && confirmation.reviewStatus === "confirmed" && (!input.onDate || confirmation.effectiveFrom <= input.onDate),
  );
  const industry = input.workplaceIndustry ?? null;
  if (!inForce && industry?.awardId) {
    return planIndustryBreaks(input.shiftMinutes, industry, input.unpaidMealMinutes, !input.assigned);
  }
  if (confirmation && input.onDate && confirmation.effectiveFrom > input.onDate) {
    return emptyPlan(`The confirmed arrangement starts ${confirmation.effectiveFrom}. It is not used for this shift.`, false);
  }
  if (!ordinaryRetailConfirmed(confirmation, input.onDate)) {
    if (!input.assigned) {
      return emptyPlan(
        "Unassigned shift. No break entitlement is planned until the person assigned has a confirmed instrument. The job title was not used.",
        true,
      );
    }
    if (confirmation?.kind === "enterprise_agreement") {
      return emptyPlan("An enterprise agreement is confirmed. Its break rules are not interpreted here.", false);
    }
    if (confirmation?.shiftwork) {
      return emptyPlan("Award-defined shiftwork is confirmed. The ordinary MA000004 break table was not applied.", false);
    }
    if (confirmation?.employmentCategory && !ORDINARY_CATEGORIES.has(confirmation.employmentCategory)) {
      return emptyPlan(
        `${confirmation.employmentCategory} employees are not covered by the ordinary MA000004 break table implemented here.`,
        false,
      );
    }
    if (confirmation?.kind === "other") {
      return emptyPlan("Another arrangement is confirmed. Its break rules are not interpreted here.", false);
    }
    return emptyPlan("This employee's award, agreement or other arrangement is not confirmed. No break entitlement was guessed.", false);
  }

  const placed = placeRetailBreaksChecked(input.shiftMinutes);
  if (!placed.ok) {
    return {
      awardId: "MA000004",
      awardLabel: RETAIL_LABEL,
      basis: placed.reason ?? "A required break could not be placed.",
      breaks: [],
      paidMinutes: 0,
      unpaidMinutes: 0,
      complete: false,
      provisional: false,
      exception: placed.reason,
    };
  }
  const breaks = placed.breaks;
  return {
    awardId: "MA000004",
    awardLabel: RETAIL_LABEL,
    basis: "Confirmed MA000004 ordinary hours, clause 16 Table 3. Paid rest stays paid. The unpaid meal is planned, not evidence it was taken.",
    breaks,
    paidMinutes: breaks.filter((b) => b.paid).reduce((sum, b) => sum + b.durationMinutes, 0),
    unpaidMinutes: breaks.filter((b) => !b.paid).reduce((sum, b) => sum + b.durationMinutes, 0),
    complete: true,
    provisional: false,
    exception: null,
  };
}

/** Plan the workplace industry's break table for one shift. */
export function planIndustryBreaks(
  shiftMinutes: number,
  industry: WorkplaceIndustry,
  unpaidMealMinutes: number | null | undefined,
  provisional: boolean,
): AwardBreakPlan {
  const awardId = industry.awardId!;
  const placed = placeBreaksChecked(industryBreakSpecs(industry, shiftMinutes, unpaidMealMinutes), shiftMinutes);
  if (!placed.ok) {
    return {
      awardId,
      awardLabel: industry.awardLabel,
      basis: placed.reason ?? "A required break could not be placed.",
      breaks: [],
      paidMinutes: 0,
      unpaidMinutes: 0,
      complete: false,
      provisional,
      exception: placed.reason,
    };
  }
  const breaks = placed.breaks;
  const elective = awardId === "MA000009" && shiftMinutes > 5 * 60 && shiftMinutes <= 6 * 60;
  return {
    awardId,
    awardLabel: industry.awardLabel,
    basis: `Workplace industry: ${industry.label} · ${industry.awardLabel}. Paid rest stays paid. The unpaid meal is planned, not evidence it was taken.${
      elective ? " An unpaid meal of up to 30 minutes applies only if the employee asks for it before the shift." : ""
    }`,
    breaks,
    paidMinutes: breaks.filter((b) => b.paid).reduce((sum, b) => sum + b.durationMinutes, 0),
    unpaidMinutes: breaks.filter((b) => !b.paid).reduce((sum, b) => sum + b.durationMinutes, 0),
    complete: true,
    provisional,
    exception: null,
  };
}

export function formatAwardBreakSummary(plan: AwardBreakPlan): string {
  if (plan.exception) return plan.exception;
  if (!plan.awardId) return plan.basis;
  if (!plan.breaks.length) return `No breaks · under 4 hours · ${plan.awardLabel}`;
  const paidRests = plan.breaks.filter((b) => b.paid);
  const meals = plan.breaks.filter((b) => !b.paid);
  const parts: string[] = [];
  if (paidRests.length) {
    parts.push(paidRests.length === 1 ? `${paidRests[0]!.durationMinutes} min paid rest` : `${paidRests.length} × ${paidRests[0]!.durationMinutes} min paid rest`);
  }
  if (meals.length) {
    parts.push(meals.length === 1 ? `${meals[0]!.durationMinutes} min unpaid meal` : `${meals.length} × ${meals[0]!.durationMinutes} min unpaid meal`);
  }
  return parts.join(" · ");
}

export type PayableBreakResult = {
  /** True when a Fair Work break table was applied to this span. */
  applied: boolean;
  unpaidMinutes: number;
  paidMinutes: number;
  payableMinutes: number;
  summary: string;
};

function resultFromSpan(worked: number, span: { unpaidMinutes: number; paidMinutes: number; summary: string }): PayableBreakResult {
  const unpaid = Math.min(Math.max(0, span.unpaidMinutes), worked);
  return {
    applied: true,
    unpaidMinutes: unpaid,
    paidMinutes: span.paidMinutes,
    payableMinutes: worked - unpaid,
    summary: span.summary,
  };
}

/**
 * Payable time for a worked span. Paid rest stays inside payable hours.
 * A confirmed arrangement wins. Otherwise the workplace industry's award is used.
 * A job title is not used. The ATO is not used.
 */
export function payableFromWorkedMinutes(input: {
  workedMinutes: number;
  confirmation?: InstrumentConfirmation | null;
  onDate?: string;
  workplaceIndustry?: WorkplaceIndustry | null;
  unpaidMealMinutes?: number | null;
}): PayableBreakResult {
  const worked = Math.max(0, Math.round(input.workedMinutes));
  const confirmation = input.confirmation ?? null;
  const inForce = Boolean(confirmation && confirmation.reviewStatus === "confirmed" && (!input.onDate || confirmation.effectiveFrom <= input.onDate));
  if (inForce) {
    const plan = planAwardBreaks({
      shiftMinutes: worked,
      confirmation,
      assigned: true,
      onDate: input.onDate,
    });
    if (plan.awardId === "MA000004") {
      const retail = workplaceIndustryById("retail");
      return resultFromSpan(worked, spanBreakForIndustry(retail, worked, clampUnpaidMeal(retail, input.unpaidMealMinutes))!);
    }
    return {
      applied: false,
      unpaidMinutes: 0,
      paidMinutes: 0,
      payableMinutes: worked,
      summary: plan.exception ?? plan.basis,
    };
  }
  const industry = input.workplaceIndustry ?? null;
  const span = spanBreakForIndustry(industry, worked, input.unpaidMealMinutes);
  if (!span) {
    return {
      applied: false,
      unpaidMinutes: 0,
      paidMinutes: 0,
      payableMinutes: worked,
      summary: industry
        ? `${industry.label} is saved for this workplace. Its Fair Work break table is not applied automatically.`
        : "This workplace has not chosen an industry. No break was guessed from a job title.",
    };
  }
  return resultFromSpan(worked, span);
}

export function workplaceIndustryForOrg(org: {
  industry?: string | null;
  settings?: { workplaceIndustryId?: string | null; unpaidMealMinutes?: number | null } | null;
} | null | undefined): { industry: WorkplaceIndustry | null; unpaidMealMinutes: number | null } {
  const industry = resolveWorkplaceIndustry(org);
  return { industry, unpaidMealMinutes: org?.settings?.unpaidMealMinutes ?? null };
}

/**
 * Put one day's unpaid meal onto the earnings lines that make up that day.
 * The longest line takes the deduction. Paid rest is never assigned here.
 */
export function unpaidMinutesByLine(lineMinutes: readonly number[], unpaidMinutes: number): number[] {
  const out = lineMinutes.map(() => 0);
  let left = Math.max(0, Math.round(unpaidMinutes));
  const order = lineMinutes
    .map((mins, i) => ({ i, mins: Math.max(0, Math.round(mins)) }))
    .filter((row) => row.mins > 0)
    .sort((a, b) => b.mins - a.mins || a.i - b.i);
  for (const cell of order) {
    if (left <= 0) break;
    const take = Math.min(left, cell.mins);
    out[cell.i] = take;
    left -= take;
  }
  return out;
}
