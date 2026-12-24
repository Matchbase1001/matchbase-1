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
