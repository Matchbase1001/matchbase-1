/**
 * Auto-roster: builds a week of draft shifts from the employer's staffing needs.
 *
 * Inputs: how many people the workplace needs in each time block, each person's
 * unavailability, and each person's minimum (and optional maximum) weekly hours.
 *
 * Method (deterministic, explainable — not a guaranteed optimum):
 *  1. The week is cut into 15-minute slots. Need per slot is the highest headcount
 *     of any block covering it. Shifts already on the roster count as cover.
 *  2. Earliest unmet slot first. Everyone free at that time is a candidate.
 *     Hours go first to whoever is furthest below their weekly minimum, then to
 *     whoever has the fewest hours this week.
 *  3. A shift runs from the unmet slot to the end of the unmet stretch, kept between
 *     the workplace's shortest and longest shift and inside the person's free time.
 *  4. One shift per person per day. A weekly maximum is never exceeded.
 *  5. When nobody is free, that time is reported as uncovered. People who still sit
 *     below their minimum are reported. Extra shifts are never invented to fill hours.
 */

import type { StaffingDay, StaffingNeed, StaffingPlan, Weekday, WeeklyAvailability } from "@/lib/domain/types";
import { addDaysToDate, zonedParts, zonedTimeToUtc } from "@/lib/workforce/intervals";

export const SLOT = 15;
export const AUTO_ROSTER_WEEKDAYS: Weekday[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

export type { StaffingDay, StaffingNeed, StaffingPlan };

export const DEFAULT_MIN_SHIFT_MINUTES = 180;
export const DEFAULT_MAX_SHIFT_MINUTES = 480;
export const DEFAULT_CANCEL_CUTOFF_HOURS = 24;
export const DEFAULT_WEEKLY_APPROVAL_HOURS = 38;

/** Cancel cutoff and weekly approval line for a workplace, with the defaults filled in. */
export function shiftRulesOf(plan: Pick<StaffingPlan, "cancelCutoffHours" | "weeklyApprovalHours"> | null | undefined) {
  return {
    cancelCutoffHours: plan?.cancelCutoffHours ?? DEFAULT_CANCEL_CUTOFF_HOURS,
    weeklyApprovalHours: plan?.weeklyApprovalHours ?? DEFAULT_WEEKLY_APPROVAL_HOURS,
  };
}

export function emptyStaffingPlan(): StaffingPlan {
  const days = {} as Record<Weekday, StaffingDay>;
  for (const d of AUTO_ROSTER_WEEKDAYS) days[d] = { open: null, close: null, needs: [] };
  return { days, minShiftMinutes: DEFAULT_MIN_SHIFT_MINUTES, maxShiftMinutes: DEFAULT_MAX_SHIFT_MINUTES, roleTitle: "Team member" };
}

/** Clean an incoming plan. Returns an error message instead of a plan when it cannot be used. */
export function sanitizeStaffingPlan(input: unknown): StaffingPlan | string {
  if (!input || typeof input !== "object") return "Add your opening hours and staff needed.";
  const raw = input as Partial<StaffingPlan>;
  const plan = emptyStaffingPlan();
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v) : NaN);
  const minShift = num(raw.minShiftMinutes);
  const maxShift = num(raw.maxShiftMinutes);
  plan.minShiftMinutes = Number.isNaN(minShift) ? DEFAULT_MIN_SHIFT_MINUTES : minShift;
  plan.maxShiftMinutes = Number.isNaN(maxShift) ? DEFAULT_MAX_SHIFT_MINUTES : maxShift;
  if (plan.minShiftMinutes < 60 || plan.minShiftMinutes > 720) return "The shortest shift must be between 1 and 12 hours.";
  if (plan.maxShiftMinutes < plan.minShiftMinutes || plan.maxShiftMinutes > 840) return "The longest shift must be at least the shortest shift and no more than 14 hours.";
  plan.roleTitle = typeof raw.roleTitle === "string" && raw.roleTitle.trim() ? raw.roleTitle.trim().slice(0, 80) : "Team member";
  const cutoff = raw.cancelCutoffHours == null ? DEFAULT_CANCEL_CUTOFF_HOURS : Number(raw.cancelCutoffHours);
  const approval = raw.weeklyApprovalHours == null ? DEFAULT_WEEKLY_APPROVAL_HOURS : Number(raw.weeklyApprovalHours);
  if (!Number.isFinite(cutoff) || cutoff < 0 || cutoff > 168) return "Staff can cancel from 0 to 168 hours (7 days) before a shift.";
  if (!Number.isFinite(approval) || approval < 1 || approval > 80) return "The approval line must be between 1 and 80 hours a week.";
  plan.cancelCutoffHours = Math.round(cutoff * 2) / 2;
  plan.weeklyApprovalHours = Math.round(approval * 2) / 2;
  for (const d of AUTO_ROSTER_WEEKDAYS) {
    const day = raw.days?.[d];
    if (!day) continue;
    const open = day.open == null ? null : num(day.open);
    const close = day.close == null ? null : num(day.close);
    if (open == null || close == null) {
      plan.days[d] = { open: null, close: null, needs: [] };
      continue;
    }
    if (Number.isNaN(open) || Number.isNaN(close) || open < 0 || close > 1440 || close <= open) return `Check the opening hours for ${dayName(d)}.`;
    const needs: StaffingNeed[] = [];
    for (const n of Array.isArray(day.needs) ? day.needs.slice(0, 24) : []) {
      const start = num(n?.start);
      const end = num(n?.end);
      const people = num(n?.people);
      if (Number.isNaN(start) || Number.isNaN(end) || Number.isNaN(people)) return `Check the staff needed on ${dayName(d)}.`;
      if (people < 1 || people > 200) return `Staff needed on ${dayName(d)} must be between 1 and 200 people.`;
      if (end <= start) return `On ${dayName(d)}, each time block must finish after it starts.`;
      if (start < open || end > close) return `On ${dayName(d)}, staff needed must be inside opening hours.`;
      needs.push({ start: snap(start), end: snap(end), people });
    }
    plan.days[d] = { open: snap(open), close: snap(close), needs: needs.sort((a, b) => a.start - b.start) };
  }
  if (raw.updatedAt && typeof raw.updatedAt === "string") plan.updatedAt = raw.updatedAt;
  return plan;
}

function snap(m: number) {
  return Math.round(m / SLOT) * SLOT;
}

/**
 * Who a day needs. An open day with no times added needs one person for the whole
 * opening hours, so switching a day on is enough to get it rostered.
 */
export function needsOf(day: StaffingDay): StaffingNeed[] {
  if (day.open == null || day.close == null) return [];
  return day.needs.length ? day.needs : [{ start: day.open, end: day.close, people: 1 }];
}

/** True when at least one day is open, so there's something to build. */
export function planHasOpenDays(plan: Pick<StaffingPlan, "days">): boolean {
  return Object.values(plan.days).some((d) => d.open != null && d.close != null);
}

export function dayName(d: Weekday) {
  return ({ mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday", sun: "Sunday" } as const)[d];
}

export interface AutoRosterPerson {
  id: string;
  name: string;
  status: string;
  startDate?: string;
  endDate?: string;
  workplaceIds: string[];
  availability?: WeeklyAvailability;
  /** Approved leave as instants. */
  leave?: { startsAt: string; endsAt: string; status: string }[];
  /** Weekly minimum in hours. Absent means none. */
  minWeeklyHours?: number;
  /** Weekly maximum in hours. Absent means no cap. */
  maxWeeklyHours?: number;
}

export interface ExistingWork {
  employeeId?: string;
  workplaceId: string;
  startsAt: string;
  endsAt: string;
}

export interface AutoRosterShift {
  employeeId: string;
  name: string;
  date: string;
  weekday: Weekday;
  startMinutes: number;
  endMinutes: number;
  spanMinutes: number;
  unpaidMinutes: number;
  paidMinutes: number;
  /** Added to reach the person's minimum weekly hours, beyond the staff needed. */
  forHours?: boolean;
}

export interface AutoRosterResult {
  shifts: AutoRosterShift[];
  uncovered: { date: string; weekday: Weekday; startMinutes: number; endMinutes: number; missing: number }[];
  people: {
    id: string;
    name: string;
    minWeeklyHours?: number;
    maxWeeklyHours?: number;
    /** Paid minutes already on the roster this week before the auto-roster ran. */
    existingPaidMinutes: number;
    addedPaidMinutes: number;
    /** Minutes still needed to reach the minimum. Zero when met or no minimum. */
    shortMinutes: number;
    daysAvailable: number;
  }[];
  totals: { neededPersonMinutes: number; coveredPersonMinutes: number; shiftCount: number };
}

type Window = [number, number];

function subtract(windows: Window[], cut: Window): Window[] {
  const out: Window[] = [];
  for (const [a, b] of windows) {
    if (cut[1] <= a || cut[0] >= b) out.push([a, b]);
    else {
      if (cut[0] > a) out.push([a, cut[0]]);
      if (cut[1] < b) out.push([cut[1], b]);
    }
  }
  return out;
}

function intersect(windows: Window[], keep: Window[]): Window[] {
  const out: Window[] = [];
  for (const [a, b] of windows) for (const [c, d] of keep) {
    const s = Math.max(a, c);
    const e = Math.min(b, d);
    if (e > s) out.push([s, e]);
  }
  return out;
}

/** Free time for one person on one date, inside opening hours. Unknown availability counts as free. */
export function freeWindows(person: AutoRosterPerson, date: string, weekday: Weekday, open: number, close: number, timeZone: string): Window[] {
  if (person.status !== "active") return [];
  if (person.startDate && person.startDate.slice(0, 10) > date) return [];
  if (person.endDate && person.endDate.slice(0, 10) < date) return [];
  let windows: Window[] = [[open, close]];
  const availability = person.availability;
  const day = availability?.days?.[weekday];
  if (day?.status === "unavailable") windows = [];
  else if (day?.status === "available" && day.blocks?.length) {
    windows = intersect(windows, day.blocks.map((b) => [b.start, b.end ?? 1440] as Window));
  }
  for (const ex of availability?.exceptions ?? []) {
    if (ex.date !== date) continue;
    if (ex.kind === "leave") windows = [];
    else if (ex.kind === "unavailable") {
      if (ex.startsAtMinutes != null && ex.endsAtMinutes != null) windows = subtract(windows, [ex.startsAtMinutes, ex.endsAtMinutes]);
      else windows = [];
    } else if (ex.kind === "available" && ex.startsAtMinutes != null && ex.endsAtMinutes != null) {
      windows = intersect([[open, close]], [[ex.startsAtMinutes, ex.endsAtMinutes]]);
    }
  }
  for (const leave of person.leave ?? []) {
    if (leave.status !== "approved") continue;
    const s = zonedParts(leave.startsAt, timeZone);
    const e = zonedParts(leave.endsAt, timeZone);
    if (s.date > date || e.date < date) continue;
    const from = s.date < date ? 0 : s.minutes;
    const to = e.date > date ? 1440 : e.minutes;
    windows = subtract(windows, [from, to]);
  }
  return windows.filter(([a, b]) => b > a);
}

export function buildAutoRoster(input: {
  plan: StaffingPlan;
  weekMonday: string;
  timeZone: string;
  workplaceId: string;
  people: AutoRosterPerson[];
  /** Work already on the roster this week, every workplace. */
  existing: ExistingWork[];
  /** Unpaid break minutes for a shift of this length (from the workplace award). */
  unpaidMinutesFor: (spanMinutes: number) => number;
}): AutoRosterResult {
  const { plan, weekMonday, timeZone, workplaceId, people, existing, unpaidMinutesFor } = input;
  const paidOf = (span: number) => span - Math.min(span, Math.max(0, unpaidMinutesFor(span)));
  const slotsPerDay = 1440 / SLOT;

  const dates = AUTO_ROSTER_WEEKDAYS.map((_, i) => addDaysToDate(weekMonday, i));
  const need: number[][] = dates.map(() => new Array(slotsPerDay).fill(0));
  const cover: number[][] = dates.map(() => new Array(slotsPerDay).fill(0));
  const givenUp: number[][] = dates.map(() => new Array(slotsPerDay).fill(0));

  AUTO_ROSTER_WEEKDAYS.forEach((wd, di) => {
    const day = plan.days[wd];
    if (day.open == null || day.close == null) return;
    for (const n of needsOf(day)) for (let s = n.start / SLOT; s < n.end / SLOT; s++) need[di]![s] = Math.max(need[di]![s]!, n.people);
  });

  const local = (iso: string) => zonedParts(iso, timeZone);
  const dayIndex = (date: string) => dates.indexOf(date);
  const used = new Map<string, number>();
  const existingPaid = new Map<string, number>();
  const busyDays = new Map<string, Set<number>>();
  const busy = (id: string) => busyDays.get(id) ?? busyDays.set(id, new Set()).get(id)!;

  for (const w of existing) {
    const s = local(w.startsAt);
    const e = local(w.endsAt);
    const di = dayIndex(s.date);
    if (di < 0) continue;
    const endMin = e.date === s.date ? e.minutes : 1440;
    if (w.workplaceId === workplaceId) for (let x = Math.floor(s.minutes / SLOT); x < Math.ceil(endMin / SLOT); x++) cover[di]![x]! += 1;
    if (w.employeeId) {
      const paid = paidOf(Math.max(0, Math.round((new Date(w.endsAt).getTime() - new Date(w.startsAt).getTime()) / 60_000)));
      used.set(w.employeeId, (used.get(w.employeeId) ?? 0) + paid);
      existingPaid.set(w.employeeId, (existingPaid.get(w.employeeId) ?? 0) + paid);
      busy(w.employeeId).add(di);
    }
  }

  const eligible = people.filter((p) => p.workplaceIds.length === 0 || p.workplaceIds.includes(workplaceId));
  const free = new Map<string, Window[][]>();
  for (const p of eligible) {
    free.set(
      p.id,
      AUTO_ROSTER_WEEKDAYS.map((wd, di) => {
        const day = plan.days[wd];
        if (day.open == null || day.close == null) return [];
        return freeWindows(p, dates[di]!, wd, day.open, day.close, timeZone);
      }),
    );
  }

  const shifts: AutoRosterShift[] = [];
  const uncovered: AutoRosterResult["uncovered"] = [];
  const deficit = (di: number, s: number) => need[di]![s]! - cover[di]![s]! - givenUp[di]![s]!;

  for (let di = 0; di < 7; di++) {
    const wd = AUTO_ROSTER_WEEKDAYS[di]!;
    const day = plan.days[wd];
    if (day.open == null || day.close == null) continue;
    const open = day.open;
    const close = day.close;
    // Guard: each pass either covers or gives up at least one slot.
    for (let guard = 0; guard < 5000; guard++) {
      let s0 = -1;
      for (let s = open / SLOT; s < close / SLOT; s++) if (deficit(di, s) > 0) { s0 = s; break; }
      if (s0 < 0) break;
      let r1 = s0;
      while (r1 < close / SLOT && deficit(di, r1) > 0) r1++;
      const startMin = s0 * SLOT;
      const runEnd = r1 * SLOT;
      const minLen = Math.min(plan.minShiftMinutes, close - open);

      type Pick = { person: AutoRosterPerson; start: number; end: number; paid: number; score: number[] };
      let best: Pick | null = null;
      for (const p of eligible) {
        if (busy(p.id).has(di)) continue;
        const win = free.get(p.id)![di]!.find(([a, b]) => a <= startMin && b > startMin);
        if (!win) continue;
        const usedBefore = used.get(p.id) ?? 0;
        const shortBefore = p.minWeeklyHours != null ? Math.max(0, p.minWeeklyHours * 60 - usedBefore) : 0;
        // Someone below their minimum hours works a longer shift (up to the longest allowed), not only the gap.
        let want = Math.max(runEnd - startMin, minLen);
        if (shortBefore > 0) while (want + SLOT <= plan.maxShiftMinutes && paidOf(want) < shortBefore) want += SLOT;
        let end = Math.min(win[1], close, startMin + plan.maxShiftMinutes, startMin + want);
        let start = startMin;
        if (end - start < minLen) start = Math.max(win[0], open, end - minLen);
        const cap = p.maxWeeklyHours != null ? p.maxWeeklyHours * 60 - (used.get(p.id) ?? 0) : Infinity;
        while (end - start >= minLen && paidOf(end - start) > cap) end -= SLOT;
        if (end - start < minLen) continue;
        const usedNow = used.get(p.id) ?? 0;
        const short = p.minWeeklyHours != null ? Math.max(0, p.minWeeklyHours * 60 - usedNow) : 0;
        const coversRun = Math.min(end, runEnd) - startMin;
        // Higher is better, compared in order.
        const score = [short > 0 ? 1 : 0, short, -usedNow, coversRun];
        const order = best ? compareScores(score, best.score) || best.person.name.localeCompare(p.name) : 1;
        if (order > 0) {
          best = { person: p, start, end, paid: paidOf(end - start), score };
        }
      }

      if (!best) {
        uncovered.push({ date: dates[di]!, weekday: wd, startMinutes: startMin, endMinutes: runEnd, missing: deficit(di, s0) });
        for (let s = s0; s < r1; s++) if (deficit(di, s) > 0) givenUp[di]![s]! += 1;
        continue;
      }
      const span = best.end - best.start;
      shifts.push({
        employeeId: best.person.id,
        name: best.person.name,
        date: dates[di]!,
        weekday: wd,
        startMinutes: best.start,
        endMinutes: best.end,
        spanMinutes: span,
        unpaidMinutes: span - best.paid,
        paidMinutes: best.paid,
      });
      for (let s = best.start / SLOT; s < best.end / SLOT; s++) cover[di]![s]! += 1;
      used.set(best.person.id, (used.get(best.person.id) ?? 0) + best.paid);
      busy(best.person.id).add(di);
    }
  }

  // Top up: anyone still below their minimum weekly hours gets shifts on days they're free,
  // busiest days first, so contracted hours are met even where the staff needed is already covered.
  const dayLoad = AUTO_ROSTER_WEEKDAYS.map((_, di) => need[di]!.reduce((t, n) => t + n, 0));
  const byLoad = [...dayLoad.keys()].sort((a, b) => dayLoad[b]! - dayLoad[a]! || a - b);
  const shortOf = (p: AutoRosterPerson) => (p.minWeeklyHours != null ? Math.max(0, p.minWeeklyHours * 60 - (used.get(p.id) ?? 0)) : 0);
  for (const p of [...eligible].filter((x) => shortOf(x) > 0).sort((a, b) => shortOf(b) - shortOf(a) || a.name.localeCompare(b.name))) {
    for (const di of byLoad) {
      if (shortOf(p) <= 0) break;
      const wd = AUTO_ROSTER_WEEKDAYS[di]!;
      const day = plan.days[wd];
      if (day.open == null || day.close == null || busy(p.id).has(di)) continue;
      const minLen = Math.min(plan.minShiftMinutes, day.close - day.open);
      const cap = p.maxWeeklyHours != null ? p.maxWeeklyHours * 60 - (used.get(p.id) ?? 0) : Infinity;
      let placed: { start: number; end: number } | null = null;
      for (const [a, b] of free.get(p.id)![di]!) {
        // Start where the day is thinnest compared with what's needed, else at the window start.
        let start = a;
        let gap = -Infinity;
        for (let s = Math.ceil(a / SLOT); s * SLOT + minLen <= b; s++) {
          const g = need[di]![s]! - cover[di]![s]!;
          if (g > gap) {
            gap = g;
            start = s * SLOT;
          }
        }
        let want = minLen;
        while (want + SLOT <= plan.maxShiftMinutes && start + want + SLOT <= b && paidOf(want) < shortOf(p)) want += SLOT;
        let end = Math.min(b, start + want);
        while (end - start >= minLen && paidOf(end - start) > cap) end -= SLOT;
        if (end - start >= minLen) {
          placed = { start, end };
          break;
        }
      }
      if (!placed) continue;
      const span = placed.end - placed.start;
      const paid = paidOf(span);
      shifts.push({ employeeId: p.id, name: p.name, date: dates[di]!, weekday: wd, startMinutes: placed.start, endMinutes: placed.end, spanMinutes: span, unpaidMinutes: span - paid, paidMinutes: paid, forHours: true });
      for (let s = placed.start / SLOT; s < placed.end / SLOT; s++) cover[di]![s]! += 1;
      used.set(p.id, (used.get(p.id) ?? 0) + paid);
      busy(p.id).add(di);
    }
  }

  // Merge uncovered pieces that touch, per day and missing count.
  const merged: AutoRosterResult["uncovered"] = [];
  for (const u of uncovered.sort((a, b) => a.date.localeCompare(b.date) || a.startMinutes - b.startMinutes)) {
    const last = merged[merged.length - 1];
    if (last && last.date === u.date && last.endMinutes >= u.startMinutes && last.missing === u.missing) last.endMinutes = Math.max(last.endMinutes, u.endMinutes);
    else merged.push({ ...u });
  }

  let neededPersonMinutes = 0;
  let coveredPersonMinutes = 0;
  for (let di = 0; di < 7; di++) for (let s = 0; s < slotsPerDay; s++) {
    neededPersonMinutes += need[di]![s]! * SLOT;
    coveredPersonMinutes += Math.min(need[di]![s]!, cover[di]![s]!) * SLOT;
  }

  return {
    shifts: shifts.sort((a, b) => a.date.localeCompare(b.date) || a.startMinutes - b.startMinutes || a.name.localeCompare(b.name)),
    uncovered: merged,
    people: eligible
      .map((p) => {
        const total = used.get(p.id) ?? 0;
        return {
          id: p.id,
          name: p.name,
          minWeeklyHours: p.minWeeklyHours,
          maxWeeklyHours: p.maxWeeklyHours,
          existingPaidMinutes: existingPaid.get(p.id) ?? 0,
          addedPaidMinutes: total - (existingPaid.get(p.id) ?? 0),
          shortMinutes: p.minWeeklyHours != null ? Math.max(0, p.minWeeklyHours * 60 - total) : 0,
          daysAvailable: free.get(p.id)!.filter((w) => w.length).length,
        };
      })
      .sort((a, b) => b.shortMinutes - a.shortMinutes || a.name.localeCompare(b.name)),
    totals: { neededPersonMinutes, coveredPersonMinutes, shiftCount: shifts.length },
  };
}

/** Positive when a is better than b. Scores compare item by item. */
function compareScores(a: number[], b: number[]): number {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! > b[i]! ? 1 : -1;
  return 0;
}

/** Instants for a drafted shift. */
export function autoShiftInstants(shift: Pick<AutoRosterShift, "date" | "startMinutes" | "endMinutes">, timeZone: string) {
  return {
    startsAt: zonedTimeToUtc(shift.date, shift.startMinutes, timeZone).toISOString(),
    endsAt: zonedTimeToUtc(shift.date, shift.endMinutes, timeZone).toISOString(),
  };
}
