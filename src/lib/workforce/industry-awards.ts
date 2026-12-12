/**
 * Workplace industry → Fair Work break table.
 *
 * Break lengths come from the modern award, not the ATO. The ATO does not set
 * meal or rest breaks. A job title is not used. Only awards whose break clause
 * is encoded here are applied. Any other industry is stored and left alone.
 *
 * MA000004 clause 16 Table 3: each unpaid meal is at least 30 and not more than 60 minutes.
 * MA000009 clause 16 Table 2: unpaid meal is no less than 30 minutes, with no 60-minute cap.
 * MA000119 clause 16 Table 2: unpaid meal is at least 30 minutes, with no 60-minute cap.
 * The 5–6 hour hospitality meal is elective and is not deducted unless the person asks for it.
 */

export type WorkplaceIndustryId = "retail" | "hospitality" | "restaurants" | "other";

export interface WorkplaceIndustry {
  id: WorkplaceIndustryId;
  label: string;
  awardId: "MA000004" | "MA000009" | "MA000119" | null;
  awardLabel: string;
  /** Minimum unpaid meal in the award. Null when this industry has no encoded table. */
  mealMin: number | null;
  /** Maximum unpaid meal. Null when the award states a minimum and no upper limit. */
  mealMax: number | null;
}

export const WORKPLACE_INDUSTRIES: readonly WorkplaceIndustry[] = [
  {
    id: "retail",
    label: "Retail",
    awardId: "MA000004",
    awardLabel: "General Retail Industry Award 2020 (MA000004)",
    mealMin: 30,
    mealMax: 60,
  },
  {
    id: "hospitality",
    label: "Hospitality",
    awardId: "MA000009",
    awardLabel: "Hospitality Industry (General) Award 2020 (MA000009)",
    mealMin: 30,
    mealMax: null,
  },
  {
    id: "restaurants",
    label: "Restaurants",
    awardId: "MA000119",
    awardLabel: "Restaurant Industry Award 2020 (MA000119)",
    mealMin: 30,
    mealMax: null,
  },
  {
    id: "other",
    label: "Another industry",
    awardId: null,
    awardLabel: "",
    mealMin: null,
    mealMax: null,
  },
];

export function workplaceIndustryById(id: string | null | undefined): WorkplaceIndustry | null {
  if (!id) return null;
  return WORKPLACE_INDUSTRIES.find((industry) => industry.id === id) ?? null;
}

/** Explicit workplace choice, then an exact industry label such as "Retail". Free text is not guessed. */
export function resolveWorkplaceIndustry(org: {
  industry?: string | null;
  settings?: { workplaceIndustryId?: string | null } | null;
} | null | undefined): WorkplaceIndustry | null {
  const chosen = workplaceIndustryById(org?.settings?.workplaceIndustryId);
  if (chosen) return chosen;
  const label = (org?.industry ?? "").trim().toLowerCase();
  if (!label || label === "not specified") return null;
  return WORKPLACE_INDUSTRIES.find((industry) => industry.id !== "other" && industry.label.toLowerCase() === label) ?? null;
}

/** Selectable unpaid-meal lengths. Only awards that state both ends of the range get a choice. */
export function unpaidMealChoices(min: number, max: number): number[] {
  const choices: number[] = [];
  for (let minutes = min; minutes <= max; minutes += 5) choices.push(minutes);
  return choices;
}

/** Owner meal length. A range is applied only when the award states both ends. Otherwise the minimum is used. */
export function clampUnpaidMeal(industry: WorkplaceIndustry | null, minutes: number | null | undefined): number {
  if (!industry?.mealMin) return 0;
  if (industry.mealMax == null) return industry.mealMin;
  const requested = Number.isFinite(minutes) ? Math.round(Number(minutes)) : industry.mealMin;
  return Math.min(industry.mealMax, Math.max(industry.mealMin, requested));
}

export interface SpanBreak {
  unpaidMinutes: number;
  paidMinutes: number;
  summary: string;
}

/** MA000004 Table 3. Each unpaid meal uses the owner's length inside 30–60. Paid rest is not deducted. */
export function retailSpanBreak(shiftMinutes: number, mealMinutes: number): SpanBreak {
  const meal = Math.min(60, Math.max(30, Math.round(mealMinutes)));
  if (shiftMinutes < 4 * 60) return { unpaidMinutes: 0, paidMinutes: 0, summary: "No breaks · under 4 hours" };
  if (shiftMinutes <= 5 * 60) return { unpaidMinutes: 0, paidMinutes: 10, summary: "10 min paid rest" };
  if (shiftMinutes < 7 * 60) {
    return { unpaidMinutes: meal, paidMinutes: 10, summary: `10 min paid rest · ${meal} min unpaid meal` };
  }
  if (shiftMinutes < 10 * 60) {
    return { unpaidMinutes: meal, paidMinutes: 20, summary: `2 × 10 min paid rest · ${meal} min unpaid meal` };
  }
  return { unpaidMinutes: meal * 2, paidMinutes: 20, summary: `2 × 10 min paid rest · 2 × ${meal} min unpaid meal` };
}

/** MA000009 Table 2. The 5–6 hour meal is elective, so it is not deducted automatically. */
export function hospitalitySpanBreak(shiftMinutes: number): SpanBreak {
  if (shiftMinutes <= 5 * 60) return { unpaidMinutes: 0, paidMinutes: 0, summary: "No breaks · 5 hours or under" };
  if (shiftMinutes <= 6 * 60) {
    return {
      unpaidMinutes: 0,
      paidMinutes: 0,
      summary: "An unpaid meal of up to 30 minutes applies only if the employee requested it before the shift. It is not deducted automatically.",
    };
  }
  if (shiftMinutes <= 8 * 60) return { unpaidMinutes: 30, paidMinutes: 0, summary: "30 min unpaid meal" };
  if (shiftMinutes <= 10 * 60) return { unpaidMinutes: 30, paidMinutes: 20, summary: "30 min unpaid meal · 20 min paid rest" };
  return { unpaidMinutes: 30, paidMinutes: 40, summary: "30 min unpaid meal · 2 × 20 min paid rest" };
}

/**
 * MA000119 Table 2. The extra 20 minute paid meal applies only when the unpaid meal
 * is rostered later than 5 hours, which a hours-only timesheet does not record.
 */
export function restaurantSpanBreak(shiftMinutes: number): SpanBreak {
  if (shiftMinutes < 5 * 60) return { unpaidMinutes: 0, paidMinutes: 0, summary: "No breaks · under 5 hours" };
  if (shiftMinutes <= 10 * 60) return { unpaidMinutes: 30, paidMinutes: 0, summary: "30 min unpaid meal" };
  return { unpaidMinutes: 30, paidMinutes: 40, summary: "30 min unpaid meal · 2 × 20 min paid rest" };
}

export function spanBreakForIndustry(industry: WorkplaceIndustry | null, shiftMinutes: number, mealMinutes: number | null | undefined): SpanBreak | null {
  if (!industry?.awardId) return null;
  if (industry.awardId === "MA000004") return retailSpanBreak(shiftMinutes, clampUnpaidMeal(industry, mealMinutes));
  if (industry.awardId === "MA000009") return hospitalitySpanBreak(shiftMinutes);
  return restaurantSpanBreak(shiftMinutes);
}

export function breakPolicyNote(input: {
  industry: WorkplaceIndustry | null;
  mealMinutes: number | null | undefined;
  /** A confirmed arrangement already decided this person's award. */
  blockedReason?: string | null;
}): string {
  if (input.blockedReason) return input.blockedReason;
  const industry = input.industry;
  if (!industry || !industry.awardId) {
    return "Choose this workplace's industry in Payroll settings. Breaks then follow that Fair Work award for every employee who does not already have a different confirmed arrangement. A job title is not used. The ATO does not set break times.";
  }
  const meal = clampUnpaidMeal(industry, input.mealMinutes);
  if (industry.awardId === "MA000004") {
    return `Hours at work follow the ${industry.awardLabel}. Each unpaid meal is ${meal} minutes. Fair Work allows 30 to 60 minutes for each unpaid meal, so that length can be changed in Payroll settings. Paid rest stays payable. Under 4 hours has no break. 4 to 5 hours is a 10 minute paid rest. More than 5 and under 7 hours adds one unpaid meal. 7 to under 10 hours is two paid rests and one unpaid meal. 10 hours or more is two paid rests and two unpaid meals.`;
  }
  if (industry.awardId === "MA000009") {
    return `Hours at work follow the ${industry.awardLabel}. The unpaid meal is 30 minutes after more than 6 hours. Fair Work sets that as a minimum and does not cap it at 60 minutes, so the length stays at 30. A shift of more than 5 and up to 6 hours can include an unpaid meal of up to 30 minutes only when the employee requests it before the shift, so it is not deducted automatically. More than 8 and up to 10 hours also has a 20 minute paid rest. More than 10 hours has two 20 minute paid rests. Paid rest stays payable.`;
  }
  return `Hours at work follow the ${industry.awardLabel}. From 5 hours, the unpaid meal is 30 minutes. Fair Work sets that as a minimum and does not cap it at 60 minutes, so the length stays at 30. More than 10 hours also has two 20 minute paid rests. Paid rest stays payable.`;
}
