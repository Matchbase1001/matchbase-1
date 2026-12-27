import type { Employee, ShiftDemand } from "@/lib/domain/workforce";
import type { WeeklyAvailability } from "@/lib/domain/types";
import { WEEKDAYS } from "@/lib/domain/types";
import { intervalMs, mergeIntervals, overlaps, localInstant, nextLocalMidnight, zonedParts, type InstantInterval } from "./intervals";
import type { CoverageSegment } from "@/lib/domain/workforce";

/**
 * Baseline policy for one person's already-counted time versus confirmed shortage.
 *
 * - confirmed, accepted: operational cover. They reduce canonical shortage and consume that person's further capacity.
 * - proposed: potential cover only. It does not reduce confirmed shortage, but it consumes that person's capacity so the planner cannot credit them again.
 * - withdrawn, declined, cancelled: neither cover nor a capacity hold.
 */
export const OPERATIONAL_COVERAGE_STATUSES = ["confirmed", "accepted"] as const;
export const PLANNER_BASELINE_STATUSES = ["confirmed", "accepted", "proposed"] as const;

export function assignmentCountsAsOperationalCover(status: string | undefined): boolean {
  return status === "confirmed" || status === "accepted";
}

export function assignmentConsumesPlannerCapacity(status: string | undefined): boolean {
  return status === "confirmed" || status === "accepted" || status === "proposed";
}

export function baselineIntervalsForPerson(
  assignments: { employeeId: string; startsAt: string; endsAt: string; status?: string }[],
  personId: string,
  window?: InstantInterval,
): InstantInterval[] {
  const raw = assignments
    .filter((a) => a.employeeId === personId && assignmentConsumesPlannerCapacity(a.status))
    .map((a) => {
      if (!window) return { startsAt: a.startsAt, endsAt: a.endsAt };
      const startsAt = new Date(Math.max(new Date(a.startsAt).getTime(), new Date(window.startsAt).getTime())).toISOString();
      const endsAt = new Date(Math.min(new Date(a.endsAt).getTime(), new Date(window.endsAt).getTime())).toISOString();
      return { startsAt, endsAt };
    })
    .filter((i) => new Date(i.endsAt).getTime() > new Date(i.startsAt).getTime());
  return mergeIntervals(raw);
}

/** Sweep-line coverage: at each instant, distinct assigned people vs required headcount. */
export function computeCoverage(shift: Pick<ShiftDemand, "startsAt" | "endsAt" | "requiredHeadcount">, assignments: { employeeId: string; startsAt: string; endsAt: string }[]): { segments: CoverageSegment[]; gaps: CoverageSegment[]; assignedPeople: number; uncoveredWorkerMinutes: number } {
  const byEmployee = new Map<string, InstantInterval[]>();
  for (const a of assignments) {
    if (!overlaps(a, shift)) continue;
    const clipped = { startsAt: new Date(Math.max(new Date(a.startsAt).getTime(), new Date(shift.startsAt).getTime())).toISOString(), endsAt: new Date(Math.min(new Date(a.endsAt).getTime(), new Date(shift.endsAt).getTime())).toISOString() };
    byEmployee.set(a.employeeId, [...(byEmployee.get(a.employeeId) ?? []), clipped]);
  }
  const people = [...byEmployee.entries()].map(([employeeId, list]) => ({ employeeId, intervals: mergeIntervals(list) }));
  const bounds = new Set<number>([new Date(shift.startsAt).getTime(), new Date(shift.endsAt).getTime()]);
  for (const p of people) for (const i of p.intervals) { bounds.add(new Date(i.startsAt).getTime()); bounds.add(new Date(i.endsAt).getTime()); }
  const sorted = [...bounds].sort((a, b) => a - b);
  const segments: CoverageSegment[] = [];
  for (let k = 0; k + 1 < sorted.length; k++) {
    const s = sorted[k]!, e = sorted[k + 1]!;
    if (e <= s) continue;
    const assigned = people.filter((p) => p.intervals.some((i) => new Date(i.startsAt).getTime() <= s && new Date(i.endsAt).getTime() >= e)).length;
    const seg: CoverageSegment = { startsAt: new Date(s).toISOString(), endsAt: new Date(e).toISOString(), required: shift.requiredHeadcount, assigned, missing: Math.max(0, shift.requiredHeadcount - assigned) };
    const last = segments.at(-1);
    if (last && last.assigned === seg.assigned && last.endsAt === seg.startsAt) last.endsAt = seg.endsAt;
    else segments.push(seg);
  }
  const gaps = segments.filter((s) => s.missing > 0);
  const uncoveredWorkerMinutes = gaps.reduce((acc, g) => acc + (intervalMs(g) / 60_000) * g.missing, 0);
  return { segments, gaps, assignedPeople: people.length, uncoveredWorkerMinutes };
}

export type DatedCoverageStatus = "fully_covers" | "partly_covers" | "unavailable" | "needs_confirmation";
export interface DatedCoverage {
  status: DatedCoverageStatus;
  coveredMs: number;
  totalMs: number;
  /** Actual covered intersections (merged, adjacent blocks combined). Unknown time is never included. */
  coveredIntervals: InstantInterval[];
  reasons: string[];
  codes: string[];
}

/**
 * STRICT dated availability. Availability is interpreted in the availability's
 * own timezone; the shift is mapped into that zone. Day splitting uses real
 * next-midnight instants (DST gaps/ambiguity respected), confirmations have
 * precedence (latest wins) and expiry, structured exceptions override weekly
 * patterns, and partial intersections are returned exactly. The recruitment
 * `coversSlot()` scorer is untouched.
 */
export function strictDatedCoverage(av: WeeklyAvailability | undefined, shift: InstantInterval, _workplaceTimezone?: string): DatedCoverage {
  const totalMs = intervalMs(shift);
  if (!av) return { status: "needs_confirmation", coveredMs: 0, totalMs, coveredIntervals: [], reasons: ["No availability provided"], codes: ["no_availability"] };
  const tz = av.timezone || _workplaceTimezone || "UTC";
  const covered: InstantInterval[] = [];
  const reasons: string[] = [];
  const codes: string[] = [];
  let sawUnknown = false, sawUnavailable = false;
  // A "can't work" time inside the shift rules the person out for that part, even where the rest of the day is unknown.
  let hardBlocked = false;

  // Split into availability-local days using true midnights.
  let cursor = new Date(shift.startsAt).getTime();
  const end = new Date(shift.endsAt).getTime();
  while (cursor < end) {
    const segEnd = Math.min(end, nextLocalMidnight(new Date(cursor), tz).getTime());
    const p = zonedParts(new Date(cursor), tz);
    const segStartMin = p.minutes;
    // Segment end in WALL-CLOCK minutes of the segment's local day. Elapsed
    // minutes are wrong across DST transitions (a 23-hour day is not 1440
    // elapsed minutes, but its wall clock still runs 0–1440).
    const ep = zonedParts(new Date(segEnd), tz);
    const segEndMin = ep.date === p.date ? ep.minutes : 1440;
    const intersect = (startMin: number, endMin: number) => {
      const s = Math.max(startMin, segStartMin), e = Math.min(endMin, segEndMin);
      if (e <= s) return;
      covered.push({ startsAt: localInstant(p.date, s, tz).toISOString(), endsAt: localInstant(p.date, e, tz).toISOString() });
    };

    const exceptions = Array.isArray(av.exceptions) ? av.exceptions : [];
    const confirmations = Array.isArray(av.confirmations) ? av.confirmations : [];
    // "Can't work 2–4pm" blocks only those hours; the rest of the day follows the usual availability.
    const isTimed = (x: (typeof exceptions)[number]) => x.kind === "unavailable" && x.startsAtMinutes != null && x.endsAtMinutes != null;
    const timedBlocks = exceptions.filter((x) => x.date === p.date && isTimed(x)).map((x) => [x.startsAtMinutes!, x.endsAtMinutes!] as const);
    const coveredBefore = covered.length;
    const ex = exceptions.find((x) => x.date === p.date && x.kind !== undefined && x.kind !== "note_only" && !isTimed(x));
    const legacy = exceptions.some((x) => x.date === p.date && (x.kind === undefined || x.kind === "note_only"));
    if (ex?.kind === "unavailable" || ex?.kind === "leave") { sawUnavailable = true; reasons.push(`${p.date}: on ${ex.kind}`); codes.push(`exception_${ex.kind}`); }
    else if (ex?.kind === "available" && ex.startsAtMinutes !== undefined && ex.endsAtMinutes !== undefined) intersect(ex.startsAtMinutes, ex.endsAtMinutes);
    else {
      const weekday = WEEKDAYS[p.weekday]!;
      // Confirmations: latest non-expired confirmation for this weekday covering any part takes precedence.
      const confs = confirmations
        .filter((c) => c.day === weekday && (!c.expiresAt || new Date(c.expiresAt).getTime() > cursor))
        .sort((a, b) => b.confirmedAt.localeCompare(a.confirmedAt));
      const conf = confs.find((c) => c.start < segEndMin && c.end > segStartMin);
      if (conf) {
        if (conf.available) intersect(conf.start, conf.end);
        else { sawUnavailable = true; reasons.push(`${p.date}: confirmed unavailable for this time`); codes.push("confirmed_unavailable"); }
      } else {
        const day = av.days?.[weekday];
        if (legacy || !day || day.status === "unknown") { sawUnknown = true; reasons.push(`${p.date}: availability not confirmed`); codes.push("availability_unknown"); }
        else if (day.status === "unavailable") { sawUnavailable = true; reasons.push(`${p.date}: unavailable`); codes.push("weekly_unavailable"); }
        else {
          const blocks = Array.isArray(day.blocks) ? day.blocks : [];
          let any = false;
          for (const b of blocks) {
            if (b.end === null) {
              if (b.start < segEndMin) { sawUnknown = true; reasons.push(`${p.date}: finish time unconfirmed`); codes.push("open_ended_block"); }
              continue;
            }
            if (b.start < segEndMin && b.end > segStartMin) { intersect(b.start, b.end); any = true; }
          }
          if (!any && !blocks.some((b) => b.end === null)) { sawUnavailable = true; reasons.push(`${p.date}: outside stated availability`); codes.push("outside_availability"); }
        }
      }
    }
    if (timedBlocks.length) {
      const blockedHere = timedBlocks.filter(([bs, be]) => bs < segEndMin && be > segStartMin);
      if (blockedHere.length) {
        hardBlocked = true;
        reasons.push(`${p.date}: can't work ${blockedHere.map(([bs, be]) => `${hhmm(bs)}–${hhmm(be)}`).join(", ")}`);
        codes.push("exception_unavailable");
        if (covered.length === coveredBefore) sawUnavailable = true;
        const pieces = covered.splice(coveredBefore);
        for (const piece of pieces) {
          let parts: InstantInterval[] = [piece];
          for (const [bs, be] of blockedHere) {
            const cutS = localInstant(p.date, bs, tz).getTime();
            const cutE = localInstant(p.date, be, tz).getTime();
            parts = parts.flatMap((x) => {
              const a = new Date(x.startsAt).getTime();
              const b = new Date(x.endsAt).getTime();
              if (cutE <= a || cutS >= b) return [x];
              const out: InstantInterval[] = [];
              if (cutS > a) out.push({ startsAt: x.startsAt, endsAt: new Date(cutS).toISOString() });
              if (cutE < b) out.push({ startsAt: new Date(cutE).toISOString(), endsAt: x.endsAt });
              return out;
            });
          }
          covered.push(...parts);
        }
        if (covered.length === coveredBefore) sawUnavailable = true;
      }
    }
    cursor = segEnd;
  }

  const coveredIntervals = mergeIntervals(covered);
  const coveredMs = coveredIntervals.reduce((a, i) => a + intervalMs(i), 0);
  const status: DatedCoverageStatus =
    coveredMs >= totalMs ? "fully_covers" : coveredMs > 0 ? "partly_covers" : sawUnknown && !hardBlocked ? "needs_confirmation" : "unavailable";
  void sawUnavailable;
  return { status, coveredMs, totalMs, coveredIntervals, reasons: [...new Set(reasons)], codes: [...new Set(codes)] };
}

export type OptionCode =
  | "employment_dates" | "not_active" | "wrong_workplace" | "missing_skill" | "qualification_missing" | "qualification_expired" | "qualification_unverified"
  | "approved_leave" | "conflict" | "rules_unverified" | "weekly_max" | "ok";

export interface InternalOption {
  employeeId: string;
  name: string;
  status: "eligible_full" | "eligible_partial" | "unavailable" | "needs_confirmation" | "unverified";
  coverage: DatedCoverage;
  reasons: string[];
  codes: OptionCode[];
  costCentsEstimate?: number;
}

const FATAL: OptionCode[] = ["employment_dates", "not_active", "wrong_workplace", "missing_skill", "qualification_missing", "qualification_expired", "approved_leave", "conflict", "weekly_max"];

/** First hard eligibility failure, if this placement must be rejected. */
export function fatalPlacementReason(option: InternalOption): string | null {
  if (option.codes.includes("approved_leave")) return "Approved leave covers this time.";
  if (option.codes.includes("conflict")) return "Already assigned to an overlapping shift.";
  if (option.codes.includes("wrong_workplace")) return "Not assigned to this workplace.";
  if (option.codes.includes("missing_skill")) return option.reasons.find((r) => r.startsWith("Missing required skill")) ?? "Missing a required skill.";
  if (option.codes.includes("qualification_expired")) return option.reasons.find((r) => r.startsWith("Qualification expired")) ?? "A required qualification has expired.";
  if (option.codes.includes("qualification_missing")) return option.reasons.find((r) => r.startsWith("Required qualification")) ?? "A required qualification is missing.";
  if (option.codes.includes("weekly_max")) return option.reasons.find((r) => r.startsWith("Weekly maximum")) ?? "Weekly maximum would be exceeded.";
  if (option.codes.includes("not_active")) return option.reasons.find((r) => r.includes("not active")) ?? "This person is not active.";
  if (option.codes.includes("employment_dates")) return "Employment dates do not cover this shift.";
  return null;
}

/** Monday of the workplace-local week containing an instant, as a date key. */
export function localWeekKey(iso: string, tz: string): string {
  const p = zonedParts(iso, tz);
  const d = new Date(`${p.date}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() - p.weekday);
  return d.toISOString().slice(0, 10);
}

/**
 * Minutes of confirmed/accepted work already committed in the same
 * workplace-local week as `shift` (excluding assignments for the shift
 * itself, whose covered time is measured separately). Uses each
 * assignment's start-week — consistent with the draft roster builder.
 */
export function weeklyCommittedMinutes(employeeId: string, shift: ShiftDemand, allAssignments: { employeeId: string; shiftId: string; startsAt: string; endsAt: string; status?: string }[]): number {
  const wk = localWeekKey(shift.startsAt, shift.timezone || "UTC");
  let total = 0;
  for (const a of allAssignments) {
    if (a.employeeId !== employeeId || a.shiftId === shift.id) continue;
    if (a.status !== "confirmed" && a.status !== "accepted" && a.status !== undefined) continue;
    if (localWeekKey(a.startsAt, shift.timezone || "UTC") !== wk) continue;
    total += intervalMs(a) / 60_000;
  }
  return total;
}

/** Internal coverage review. Eligibility is derived from stable codes, never from message text. */
export function internalOption(employee: Employee, shift: ShiftDemand, allAssignments: { employeeId: string; shiftId: string; startsAt: string; endsAt: string; status?: string }[], hourlyRateCents?: number): InternalOption {
  const reasons: string[] = [];
  const codes: OptionCode[] = [];
  const add = (code: OptionCode, msg: string) => { codes.push(code); reasons.push(msg); };
  let unverified = false;
  if (new Date(employee.startDate).getTime() > new Date(shift.startsAt).getTime() || (employee.endDate && new Date(employee.endDate).getTime() < new Date(shift.endsAt).getTime())) add("employment_dates", "Employment dates do not cover this shift");
  if (employee.status !== "active") add("not_active", `Employee is ${employee.status}, not active`);
  const workplaceIds = employee.workplaceIds ?? [];
  if (workplaceIds.length && !workplaceIds.includes(shift.workplaceId)) add("wrong_workplace", "Not assigned to this workplace");
  const employeeSkills = employee.skills ?? [];
  const missingSkills = (shift.requiredSkills ?? []).filter((s) => !employeeSkills.some((x) => x.toLowerCase() === s.toLowerCase()));
  if (missingSkills.length) add("missing_skill", `Missing required skill: ${missingSkills.join(", ")}`);
  for (const q of shift.requiredQualifications ?? []) {
    const fact = (employee.qualifications ?? []).find((x) => x.name.toLowerCase() === q.toLowerCase());
    if (!fact) add("qualification_missing", `Required qualification not on record: ${q}`);
    else if (fact.expiresAt && new Date(fact.expiresAt).getTime() < new Date(shift.startsAt).getTime()) add("qualification_expired", `Qualification expired: ${q}`);
    else if (!fact.expiresAt) { unverified = true; add("qualification_unverified", `Qualification currency unverified: ${q}`); }
  }
  if ((employee.leave ?? []).find((l) => l.status === "approved" && overlaps(l, shift))) add("approved_leave", "Approved leave covers this shift");
  // Declined/withdrawn assignments are not conflicts.
  const conflict = allAssignments.find((a) => a.employeeId === employee.id && a.shiftId !== shift.id && a.status !== "declined" && a.status !== "withdrawn" && overlaps(a, shift));
  if (conflict) add("conflict", "Already assigned to an overlapping shift");
  // Without a weekly limit set for the person, the standard 38-hour week is the limit (checked below)
  // rather than marking everyone "unverified", which stopped swaps and pick-ups for nearly all staff.
  const weeklyMax = employee.maxWeeklyHours ?? 38;
  const coverage = strictDatedCoverage(employee.availability, shift, shift.timezone);
  // Hard: configured weekly maximum, counting work already committed in the
  // shift's local week plus this shift's covered time. Enforced here so EVERY
  // path that consults eligibility (proposal, extra-hours, draft, confirm)
  // shares the same check — never only in the draft builder.
  if (coverage.coveredMs > 0) {
    const used = weeklyCommittedMinutes(employee.id, shift, allAssignments);
    if (used + coverage.coveredMs / 60_000 > weeklyMax * 60) {
      add("weekly_max", `Weekly maximum of ${weeklyMax}h would be exceeded (${Math.round(used / 60)}h already committed this week)`);
    }
  }
  reasons.push(...coverage.reasons);
  let status: InternalOption["status"];
  if (codes.some((c) => FATAL.includes(c)) || coverage.status === "unavailable") status = "unavailable";
  else if (unverified) status = "unverified";
  else if (coverage.status === "needs_confirmation") status = "needs_confirmation";
  else if (coverage.status === "partly_covers") status = "eligible_partial";
  else status = "eligible_full";
  const costCentsEstimate = hourlyRateCents ? Math.round((coverage.coveredMs / 3_600_000) * hourlyRateCents) : undefined;
  return { employeeId: employee.id, name: employee.fullName, status, coverage, reasons: [...new Set(reasons)], codes, ...(costCentsEstimate !== undefined ? { costCentsEstimate } : {}) };
}

function hhmm(m: number): string {
  const h = Math.floor(m / 60) % 24;
  const mm = m % 60;
  return `${h % 12 === 0 ? 12 : h % 12}${mm ? `:${String(mm).padStart(2, "0")}` : ""}${h < 12 ? "am" : "pm"}`;
}
