import type { StaffingPlan } from "@/lib/domain/types";
import type { ShiftAssignment, ShiftDemand } from "@/lib/domain/workforce";
import { AUTO_ROSTER_WEEKDAYS, needsOf, SLOT } from "./auto-roster";
import { addDaysToDate, zonedParts } from "./intervals";

export interface DayGap {
  /** Minutes after local midnight. */
  startMinutes: number;
  endMinutes: number;
  /** How many more people are needed over that time. */
  missing: number;
}

export interface DayCover {
  date: string;
  /** False when nothing says how many people this day needs (no Staff needed and no shifts). */
  planned: boolean;
  /** Times the Staff needed plan isn't covered by people rostered (offered, accepted or confirmed). */
  gaps: DayGap[];
  /** Places on shifts nobody is on yet. */
  openShifts: { shiftId: string; roleTitle: string; startsAt: string; endsAt: string; open: number }[];
}

const LIVE = new Set(["proposed", "accepted", "confirmed"]);

/**
 * What's missing on each day of a week at one workplace: the times the Staff
 * needed plan still needs people, and open places on the shifts already made.
 */
export function rosterGaps(args: {
  plan: StaffingPlan | null | undefined;
  weekMonday: string;
  timeZone: string;
  workplaceId: string;
  shifts: readonly ShiftDemand[];
  assignments: readonly ShiftAssignment[];
}): DayCover[] {
  const slots = 1440 / SLOT;
  const out: DayCover[] = [];
  const shifts = args.shifts.filter((s) => s.workplaceId === args.workplaceId && s.status !== "cancelled");
  const live = args.assignments.filter((a) => LIVE.has(a.status));
  const byShift = new Map<string, ShiftAssignment[]>();
  for (const a of live) byShift.set(a.shiftId, [...(byShift.get(a.shiftId) ?? []), a]);

  for (let i = 0; i < 7; i++) {
    const date = addDaysToDate(args.weekMonday, i);
    const day = args.plan?.days?.[AUTO_ROSTER_WEEKDAYS[i]!];
    const need = new Array<number>(slots).fill(0);
    const cover = new Array<number>(slots).fill(0);
    const dayNeeds = day ? needsOf(day) : [];
    const hasNeeds = dayNeeds.length > 0;
    if (hasNeeds) for (const n of dayNeeds) for (let s = Math.floor(n.start / SLOT); s < Math.ceil(n.end / SLOT); s++) need[s] = Math.max(need[s]!, n.people);

    const todays = shifts.filter((s) => zonedParts(s.startsAt, s.timezone || args.timeZone).date === date);
    for (const s of todays) {
      for (const a of byShift.get(s.id) ?? []) {
        const from = zonedParts(a.startsAt, args.timeZone);
        const to = zonedParts(a.endsAt, args.timeZone);
        if (from.date !== date) continue;
        const end = to.date === date ? to.minutes : 1440;
        for (let x = Math.floor(from.minutes / SLOT); x < Math.ceil(end / SLOT); x++) cover[x]! += 1;
      }
    }

    const gaps: DayGap[] = [];
    for (let s = 0; s < slots; s++) {
      const missing = need[s]! - cover[s]!;
      if (missing <= 0) continue;
      const last = gaps[gaps.length - 1];
      if (last && last.endMinutes === s * SLOT && last.missing === missing) last.endMinutes += SLOT;
      else gaps.push({ startMinutes: s * SLOT, endMinutes: (s + 1) * SLOT, missing });
    }

    const openShifts = todays
      .map((s) => ({ shiftId: s.id, roleTitle: s.roleTitle, startsAt: s.startsAt, endsAt: s.endsAt, open: Math.max(0, (s.requiredHeadcount ?? 1) - (byShift.get(s.id)?.length ?? 0)) }))
      .filter((s) => s.open > 0);

    out.push({ date, planned: hasNeeds || todays.length > 0, gaps, openShifts });
  }
  return out;
}
