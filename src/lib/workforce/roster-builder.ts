import type { Employee, ShiftDemand } from "@/lib/domain/workforce";
import { computeCoverage, internalOption } from "./coverage";
import { overlaps, zonedParts, type InstantInterval } from "./intervals";

/**
 * Weekly/fortnightly DRAFT roster builder. Deterministic greedy heuristic —
 * disclosed, not an optimiser. Hard constraints are NEVER relaxed to make
 * demand feasible: availability (strict dated), approved leave, employment
 * dates, workplace, essential skills/qualifications, conflicts with confirmed
 * work, weekly maximum hours and minimum rest. Preferences (target/desired
 * hours, contracted minimums) order proposals and are reported, not enforced
 * by inventing work. Unmet employee minimums are surfaced separately from
 * uncovered business demand. Output is proposals only — publication and
 * confirmation remain explicit authorised decisions.
 */
export interface RosterProposal { shiftId: string; employeeId: string; name: string; startsAt: string; endsAt: string; minutes: number }
export interface RosterBuildResult {
  proposals: RosterProposal[];
  /** Business demand still uncovered after the draft, per shift (exact segments). */
  uncovered: { shiftId: string; roleTitle: string; segments: { startsAt: string; endsAt: string; missing: number }[]; uncoveredWorkerMinutes: number }[];
  /** Employees whose contracted minimum is not met by confirmed + proposed hours (obligation shortfall, NOT demand). */
  unmetMinimums: { employeeId: string; name: string; shortfallMinutes: number }[];
  /** Why each shift could not be fully drafted (stable, explainable). */
  reasons: { shiftId: string; message: string }[];
  method: string;
}

interface AssignmentLike { employeeId: string; shiftId: string; startsAt: string; endsAt: string; status?: string }

const minutes = (i: InstantInterval) => (new Date(i.endsAt).getTime() - new Date(i.startsAt).getTime()) / 60_000;

/** Local (workplace-tz) week key: the Monday date of the week containing the instant. */
function weekKey(iso: string, tz: string): string {
  const p = zonedParts(iso, tz);
  const d = new Date(`${p.date}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() - p.weekday);
  return d.toISOString().slice(0, 10);
}

export function buildRosterDraft(input: {
  demands: ShiftDemand[];
  employees: Employee[];
  assignments: AssignmentLike[];
}): RosterBuildResult {
  const { demands, employees, assignments } = input;
  const confirmed = assignments.filter((a) => a.status === "confirmed");
  const draft: AssignmentLike[] = [];
  const proposals: RosterProposal[] = [];
  const uncovered: RosterBuildResult["uncovered"] = [];
  const reasons: RosterBuildResult["reasons"] = [];

  // Weekly minutes per employee (confirmed + drafted), keyed by workplace-local week.
  const weekly = new Map<string, number>();
  const key = (employeeId: string, iso: string, tz: string) => `${employeeId}@${weekKey(iso, tz)}`;
  for (const a of confirmed) weekly.set(key(a.employeeId, a.startsAt, demands.find((d) => d.id === a.shiftId)?.timezone ?? "UTC"), (weekly.get(key(a.employeeId, a.startsAt, demands.find((d) => d.id === a.shiftId)?.timezone ?? "UTC")) ?? 0) + minutes(a));

  const sortedDemands = [...demands].filter((d) => d.status !== "cancelled").sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  for (const shift of sortedDemands) {
    const live = [...confirmed, ...draft].filter((a) => a.shiftId === shift.id);
    let gaps = computeCoverage(shift, live).gaps;
    if (!gaps.length) continue;
    // Deterministic order: employees furthest below target/minimum first, then name.
    const ordered = [...employees].sort((a, b) => {
      const short = (e: Employee) => (e.conditions?.targetHoursPerWeek ?? e.conditions?.contractedMinHoursPerWeek ?? 0) * 60 - (weekly.get(key(e.id, shift.startsAt, shift.timezone)) ?? 0);
      return short(b) - short(a) || a.fullName.localeCompare(b.fullName);
    });
    const blockedReasons = new Set<string>();
    for (const emp of ordered) {
      if (!gaps.length) break;
      const all = [...assignments, ...draft];
      const option = internalOption(emp, shift, all);
      if (option.status !== "eligible_full" && option.status !== "eligible_partial") { blockedReasons.add(`${emp.fullName}: ${option.status.replaceAll("_", " ")}`); continue; }
      // Propose ONLY the actual residual demand: intersect the employee's
      // covered intervals with the currently uncovered gap segments. A person
      // available 9–5 is never proposed for 9–5 when only 1–5 remains.
      const residual: InstantInterval[] = [];
      for (const ci of option.coverage.coveredIntervals) {
        for (const g of gaps) {
          const s = new Date(Math.max(new Date(ci.startsAt).getTime(), new Date(g.startsAt).getTime())).toISOString();
          const e = new Date(Math.min(new Date(ci.endsAt).getTime(), new Date(g.endsAt).getTime())).toISOString();
          if (s < e) residual.push({ startsAt: s, endsAt: e });
        }
      }
      if (!residual.length) continue;
      let proposedForEmp = false;
      for (const interval of residual) {
        // Hard: weekly maximum (cumulative across this employee's proposals).
        const wk = key(emp.id, interval.startsAt, shift.timezone);
        const used = weekly.get(wk) ?? 0;
        if (emp.maxWeeklyHours !== undefined && used + minutes(interval) > emp.maxWeeklyHours * 60) { blockedReasons.add(`${emp.fullName}: weekly maximum would be exceeded`); continue; }
        // Hard: minimum rest vs confirmed/drafted neighbours.
        const rest = emp.conditions?.minRestHoursBetweenShifts;
        if (rest !== undefined) {
          const clash = [...confirmed, ...draft].filter((a) => a.employeeId === emp.id).some((a) => {
            const gapH = Math.max(new Date(a.startsAt).getTime() - new Date(interval.endsAt).getTime(), new Date(interval.startsAt).getTime() - new Date(a.endsAt).getTime()) / 3_600_000;
            return !overlaps(a, interval) && gapH < rest;
          });
          if (clash) { blockedReasons.add(`${emp.fullName}: minimum rest would be breached`); continue; }
        }
        draft.push({ employeeId: emp.id, shiftId: shift.id, startsAt: interval.startsAt, endsAt: interval.endsAt, status: "proposed" });
        proposals.push({ shiftId: shift.id, employeeId: emp.id, name: emp.fullName, startsAt: interval.startsAt, endsAt: interval.endsAt, minutes: minutes(interval) });
        weekly.set(wk, used + minutes(interval));
        proposedForEmp = true;
      }
      if (proposedForEmp) gaps = computeCoverage(shift, [...live, ...draft.filter((a) => a.shiftId === shift.id)]).gaps;
    }
    const finalCov = computeCoverage(shift, [...confirmed, ...draft].filter((a) => a.shiftId === shift.id));
    if (finalCov.gaps.length) {
      uncovered.push({ shiftId: shift.id, roleTitle: shift.roleTitle, segments: finalCov.gaps, uncoveredWorkerMinutes: finalCov.uncoveredWorkerMinutes });
      reasons.push({ shiftId: shift.id, message: `Still missing ${finalCov.gaps.map((g) => `${g.missing}`).join("/")} across ${finalCov.gaps.length} interval(s). ${[...blockedReasons].slice(0, 4).join("; ") || "No further eligible employees."} Hard constraints were not relaxed.` });
    }
  }

  // Unmet contracted minimums (confirmed + proposed) per employee/week of first demand.
  const unmetMinimums: RosterBuildResult["unmetMinimums"] = [];
  if (sortedDemands.length) {
    const first = sortedDemands[0]!;
    for (const emp of employees) {
      const min = emp.conditions?.contractedMinHoursPerWeek;
      if (!min) continue;
      const used = weekly.get(key(emp.id, first.startsAt, first.timezone)) ?? 0;
      if (used < min * 60) unmetMinimums.push({ employeeId: emp.id, name: emp.fullName, shortfallMinutes: min * 60 - used });
    }
  }

  return {
    proposals, uncovered, unmetMinimums, reasons,
    method: "Deterministic greedy draft (employees furthest below target first). Heuristic — not a guaranteed optimum. Hard constraints never relaxed; costs are not estimated here and nothing is award-costed.",
  };
}
