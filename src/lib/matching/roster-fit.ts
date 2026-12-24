/**
 * Roster fit: how much of a workplace's hardest-to-fill time an applicant
 * could cover. From the workplace's staffing plan (people needed per time
 * block) and the current team's availability, each block's shortfall is
 * worked out; an applicant who says they're available for the blocks with
 * the biggest shortfall gets the highest roster fit.
 *
 * Shown beside the score and offered as a sort order. It never changes the
 * score itself, which only reflects the employer's must-haves and priorities.
 */
import type { StaffingPlan, Weekday, WeeklyAvailability } from "@/lib/domain/types";

const DAYS: Weekday[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const DAY_LABEL: Record<Weekday, string> = { mon: "Mon", tue: "Tue", wed: "Wed", thu: "Thu", fri: "Fri", sat: "Sat", sun: "Sun" };

export interface HardBlock {
  day: Weekday;
  start: number;
  end: number;
  short: number;
}

export function covers(av: WeeklyAvailability | null | undefined, day: Weekday, start: number, end: number): boolean {
  const d = av?.days?.[day];
  if (!d || d.status !== "available") return false;
  if (!d.blocks?.length) return true;
  return d.blocks.some((b) => b.start <= start && (b.end ?? 24 * 60) >= end);
}

/** Blocks the current team can't fully cover, biggest shortfall first. */
export function hardBlocks(plan: StaffingPlan, team: readonly (WeeklyAvailability | null | undefined)[]): HardBlock[] {
  const out: HardBlock[] = [];
  for (const day of DAYS) {
    for (const n of plan.days[day]?.needs ?? []) {
      const able = team.filter((av) => covers(av, day, n.start, n.end)).length;
      // Each person works only part of the week: count an available person as covering half a seat.
      const short = n.people - able * 0.5;
      if (short > 0) out.push({ day, start: n.start, end: n.end, short });
    }
  }
  return out.sort((a, b) => b.short - a.short);
}

const hm = (m: number) => {
  const h = Math.floor(m / 60);
  const mm = m % 60;
  const ap = h >= 12 ? "pm" : "am";
  const h12 = h % 12 || 12;
  return mm ? `${h12}:${String(mm).padStart(2, "0")}${ap}` : `${h12}${ap}`;
};

export interface RosterFit {
  /** 0–100: share of the shortfall this applicant could help cover. Null with no plan or no shortfall. */
  fit: number | null;
  covered: number;
  of: number;
  label: string;
}

export function rosterFit(av: WeeklyAvailability | null | undefined, blocks: readonly HardBlock[]): RosterFit {
  if (!blocks.length) return { fit: null, covered: 0, of: 0, label: "" };
  const total = blocks.reduce((s, b) => s + b.short, 0);
  const hit = blocks.filter((b) => covers(av, b.day, b.start, b.end));
  const fit = Math.round((hit.reduce((s, b) => s + b.short, 0) / total) * 100);
  const top = hit.slice(0, 2).map((b) => `${DAY_LABEL[b.day]} ${hm(b.start)}–${hm(b.end)}`);
  const label = !av
    ? "No availability given yet"
    : hit.length
      ? `Covers ${hit.length} of your ${blocks.length} hardest-to-fill blocks${top.length ? ` (${top.join(", ")})` : ""}`
      : "Doesn't cover your hardest-to-fill times";
  return { fit, covered: hit.length, of: blocks.length, label };
}

export interface FillCandidate {
  id: string;
  availability: WeeklyAvailability | null | undefined;
  score: number;
}

/**
 * Smallest group of applicants who together cover the hard-to-fill blocks.
 * Greedy set cover: each block needs `ceil(short)` people; keep picking whoever
 * fills the most still-open places (higher score breaks ties) until every
 * block is covered or nobody left helps. Close to the smallest group in
 * practice and fast for thousands of applicants.
 */
export function fillRoster(blocks: readonly HardBlock[], pool: readonly FillCandidate[]): { picked: string[]; covered: number; of: number; uncovered: HardBlock[] } {
  const need = blocks.map((b) => Math.ceil(b.short));
  const can = pool.map((c) => blocks.map((b) => covers(c.availability, b.day, b.start, b.end)));
  const used = new Set<number>();
  const picked: string[] = [];
  for (;;) {
    let best = -1;
    let bestGain = 0;
    for (let i = 0; i < pool.length; i++) {
      if (used.has(i)) continue;
      let gain = 0;
      for (let k = 0; k < blocks.length; k++) if (need[k]! > 0 && can[i]![k]) gain++;
      if (gain > bestGain || (gain === bestGain && gain > 0 && best >= 0 && pool[i]!.score > pool[best]!.score)) {
        best = i;
        bestGain = gain;
      }
    }
    if (best < 0 || bestGain === 0) break;
    used.add(best);
    picked.push(pool[best]!.id);
    for (let k = 0; k < blocks.length; k++) if (can[best]![k] && need[k]! > 0) need[k]!--;
  }
  const uncovered = blocks.filter((_, k) => need[k]! > 0);
  return { picked, covered: blocks.length - uncovered.length, of: blocks.length, uncovered };
}
