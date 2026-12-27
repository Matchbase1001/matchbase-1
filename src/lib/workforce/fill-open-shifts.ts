import type { Employee, ShiftDemand } from "@/lib/domain/workforce";
import { internalOption, localWeekKey } from "./coverage";

/**
 * Fill the open places on shifts the employer already made (by hand or copied),
 * before the staffing plan adds any new shifts.
 *
 * Each place gets one person, picked in this order:
 *   1. available for the whole shift (stated availability covers it)
 *   2. availability not set yet for that day (they're asked and can decline)
 * and within each, whoever has the fewest hours that week, then anyone below
 * their minimum. People are never picked who are on leave, already on an
 * overlapping shift, at another workplace, missing a required skill or
 * qualification, outside their employment dates, past their weekly maximum,
 * or who said they're unavailable. Everything picked is a proposal: staff
 * accept, and nothing is final until the employer confirms or publishes.
 */
export interface OpenShiftFill {
  shiftId: string;
  employeeId: string;
  name: string;
  roleTitle: string;
  startsAt: string;
  endsAt: string;
  timezone: string;
  /** "available": stated availability covers it. "unconfirmed": they haven't set availability for that day. */
  basis: "available" | "unconfirmed";
}

export interface OpenShiftGap {
  shiftId: string;
  roleTitle: string;
  startsAt: string;
  endsAt: string;
  timezone: string;
  missing: number;
  why: string;
}

interface AssignmentLike {
  employeeId: string;
  shiftId: string;
  startsAt: string;
  endsAt: string;
  status?: string;
}

const ACTIVE = new Set(["proposed", "accepted", "confirmed"]);
const mins = (a: { startsAt: string; endsAt: string }) => (new Date(a.endsAt).getTime() - new Date(a.startsAt).getTime()) / 60_000;

/** Places still open on a shift: headcount minus people proposed, accepted or confirmed. */
export function openPlaces(shift: Pick<ShiftDemand, "id" | "requiredHeadcount">, assignments: AssignmentLike[]): number {
  const taken = assignments.filter((a) => a.shiftId === shift.id && ACTIVE.has(a.status ?? "")).length;
  return Math.max(0, (shift.requiredHeadcount ?? 1) - taken);
}

export function fillOpenShifts(input: { shifts: ShiftDemand[]; employees: Employee[]; assignments: AssignmentLike[] }): { fills: OpenShiftFill[]; gaps: OpenShiftGap[] } {
  const fills: OpenShiftFill[] = [];
  const gaps: OpenShiftGap[] = [];
  // Picks made in this run count as work for conflicts and weekly hours from here on.
  const working: AssignmentLike[] = input.assignments.filter((a) => a.status !== "declined" && a.status !== "withdrawn");
  const weekMinutes = (employeeId: string, shift: ShiftDemand) => {
    const wk = localWeekKey(shift.startsAt, shift.timezone || "UTC");
    return working.filter((a) => a.employeeId === employeeId && localWeekKey(a.startsAt, shift.timezone || "UTC") === wk).reduce((t, a) => t + mins(a), 0);
  };

  const shifts = input.shifts.filter((s) => s.status !== "cancelled").sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.id.localeCompare(b.id));
  for (const shift of shifts) {
    let open = openPlaces(shift, working);
    if (!open) continue;
    const onShift = new Set(working.filter((a) => a.shiftId === shift.id).map((a) => a.employeeId));
    const blocked = new Map<string, number>();
    const ranked = input.employees
      .filter((e) => !onShift.has(e.id))
      .map((e) => {
        // Status undefined counts this run's picks toward the weekly maximum.
        const option = internalOption(
          e,
          shift,
          working.map((a) => (ACTIVE.has(a.status ?? "") ? { ...a, status: a.status === "proposed" ? undefined : a.status } : a)),
        );
        return { e, option };
      })
      .filter(({ option }) => {
        const ok = option.status === "eligible_full" || option.status === "needs_confirmation";
        if (!ok) {
          const why = option.codes.includes("approved_leave")
            ? "on leave"
            : option.codes.includes("conflict")
              ? "already on a shift then"
              : option.codes.includes("weekly_max")
                ? "at their weekly hours limit"
                : option.codes.some((c) => c === "missing_skill" || c.startsWith("qualification"))
                  ? "missing a required skill or certificate"
                  : option.codes.includes("wrong_workplace")
                    ? "work at another workplace"
                    : option.status === "eligible_partial"
                      ? "only free for part of it"
                      : "not available then";
          blocked.set(why, (blocked.get(why) ?? 0) + 1);
        }
        return ok;
      })
      .sort((a, b) => {
        const rank = (s: string) => (s === "eligible_full" ? 0 : 1);
        const short = (e: Employee) => {
          const min = e.conditions?.contractedMinHoursPerWeek ?? 0;
          return min * 60 - weekMinutes(e.id, shift) > 0 ? 0 : 1;
        };
        return rank(a.option.status) - rank(b.option.status) || short(a.e) - short(b.e) || weekMinutes(a.e.id, shift) - weekMinutes(b.e.id, shift) || a.e.fullName.localeCompare(b.e.fullName);
      });

    for (const { e, option } of ranked) {
      if (!open) break;
      const pick: AssignmentLike = { employeeId: e.id, shiftId: shift.id, startsAt: shift.startsAt, endsAt: shift.endsAt, status: "proposed" };
      working.push(pick);
      fills.push({
        shiftId: shift.id,
        employeeId: e.id,
        name: e.fullName,
        roleTitle: shift.roleTitle,
        startsAt: shift.startsAt,
        endsAt: shift.endsAt,
        timezone: shift.timezone,
        basis: option.status === "eligible_full" ? "available" : "unconfirmed",
      });
      open--;
    }
    if (open) {
      const why = [...blocked.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([w, n]) => `${n} ${w}`)
        .join(", ");
      gaps.push({ shiftId: shift.id, roleTitle: shift.roleTitle, startsAt: shift.startsAt, endsAt: shift.endsAt, timezone: shift.timezone, missing: open, why: why || "nobody else at this workplace" });
    }
  }
  return { fills, gaps };
}
