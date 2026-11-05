/**
 * Roster break entitlements from the business sector.
 *
 * General Retail Industry Award 2020 (MA000004) clause 16, Table 3:
 * https://awards.fairwork.gov.au/MA000004.html
 * Rest breaks are paid. Meal breaks are unpaid (minimum 30 minutes).
 * Breaks are not rostered in the first or last hour, and a rest break is not
 * combined with a meal break. A meal break starts before five hours of work.
 */

export type AwardId = "MA000004";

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
}

const RETAIL_LABEL = "General Retail Industry Award (MA000004)";

/** Retail award when the business sector is retail, or a mixed business is scheduling a retail job. */
export function resolveBreakAward(industry: string, roleTitle: string): AwardId | null {
  const sector = industry.toLowerCase();
  const role = roleTitle.toLowerCase();
  const sectorIsRetail = /\bretail\b/.test(sector) || sector.includes("ma000004") || sector.includes("ma00004");
  const mixed =
    /\bmulti-sector\b/.test(sector) ||
    (sectorIsRetail && /\b(hospitality|health|healthcare|logistics|manufacturing|education)\b/.test(sector));
  const roleIsRetail = /\bretail\b/.test(role) || /\b(store manager|shift supervisor|merchandiser|stock controller)\b/.test(role);
  if (!mixed && sectorIsRetail) return "MA000004";
  if (roleIsRetail) return "MA000004";
  return null;
}

interface Spec {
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

function conflicts(placed: PlannedBreak[], start: number, duration: number) {
  const gap = 15;
  return placed.some((p) => start < p.startOffsetMinutes + p.durationMinutes + gap && start + duration + gap > p.startOffsetMinutes);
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

/** Place Table 3 breaks inside the shift under clause 16.5. */
export function placeRetailBreaks(shiftMinutes: number): PlannedBreak[] {
  const specs = retailBreakSpecs(shiftMinutes);
  if (!specs.length) return [];
  const earliest = 60;
  const latestEnd = shiftMinutes - 60;
  if (latestEnd - earliest < 10) return [];

  const placed: PlannedBreak[] = [];
  const meals = specs.filter((s) => s.kind === "meal");
  meals.forEach((meal, index) => {
    const maxStart = Math.min(latestEnd - meal.durationMinutes, index === 0 ? 5 * 60 - meal.durationMinutes : latestEnd - meal.durationMinutes);
    const preferred = index === 0 ? Math.floor(shiftMinutes * 0.45) : Math.floor(shiftMinutes * 0.72);
    scan(placed, meal, earliest, Math.max(earliest, maxStart), preferred, earliest, latestEnd);
  });

  for (const rest of specs.filter((s) => s.kind === "rest")) {
    const mid = Math.floor(shiftMinutes / 2);
    const from = rest.half === "second" ? Math.max(earliest, mid) : earliest;
    const to = rest.half === "first" ? Math.min(latestEnd - rest.durationMinutes, mid - rest.durationMinutes) : latestEnd - rest.durationMinutes;
    const preferred = rest.half === "second" ? Math.floor(shiftMinutes * 0.75) : Math.floor(shiftMinutes * 0.28);
    scan(placed, rest, from, Math.max(from, to), preferred, earliest, latestEnd);
  }

  return placed.sort((a, b) => a.startOffsetMinutes - b.startOffsetMinutes);
}

export function planAwardBreaks(input: { industry: string; roleTitle: string; shiftMinutes: number }): AwardBreakPlan {
  const awardId = resolveBreakAward(input.industry, input.roleTitle);
  if (awardId !== "MA000004") {
    return {
      awardId: null,
      awardLabel: "No award break table",
      basis: input.industry.trim() || "Unspecified sector",
      breaks: [],
      paidMinutes: 0,
      unpaidMinutes: 0,
    };
  }
  const breaks = placeRetailBreaks(input.shiftMinutes);
  const sectorRetail = /\bretail\b/i.test(input.industry) || /ma000004/i.test(input.industry);
  return {
    awardId,
    awardLabel: RETAIL_LABEL,
    basis: sectorRetail ? `Business sector · ${input.industry.trim()}` : `Job · ${input.roleTitle.trim()}`,
    breaks,
    paidMinutes: breaks.filter((b) => b.paid).reduce((sum, b) => sum + b.durationMinutes, 0),
    unpaidMinutes: breaks.filter((b) => !b.paid).reduce((sum, b) => sum + b.durationMinutes, 0),
  };
}

export function formatAwardBreakSummary(plan: AwardBreakPlan): string {
  if (!plan.awardId) return `No automatic breaks for ${plan.basis}.`;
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
