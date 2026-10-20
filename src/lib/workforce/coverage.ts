import type { Employee, ShiftDemand } from "@/lib/domain/workforce";
import type { WeeklyAvailability } from "@/lib/domain/types";
import { WEEKDAYS } from "@/lib/domain/types";
import { intervalMs, mergeIntervals, overlaps, zonedParts, type InstantInterval } from "./intervals";
import type { CoverageSegment } from "@/lib/domain/workforce";

/** Sweep-line coverage: at each instant, distinct assigned people vs required headcount. */
export function computeCoverage(shift: Pick<ShiftDemand, "startsAt" | "endsAt" | "requiredHeadcount">, assignments: { employeeId: string; startsAt: string; endsAt: string }[]): { segments: CoverageSegment[]; gaps: CoverageSegment[]; assignedPeople: number } {
  // Count a person once: merge each employee's own overlaps first, clip to the shift.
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
  return { segments, gaps: segments.filter((s) => s.missing > 0), assignedPeople: people.length };
}

export type DatedCoverageStatus = "fully_covers" | "partly_covers" | "unavailable" | "needs_confirmation";
export interface DatedCoverage { status: DatedCoverageStatus; coveredMs: number; totalMs: number; reasons: string[] }

/**
 * STRICT dated availability: full containment only. Partial/unknown never
 * becomes full cover (unlike recruitment `coversSlot`, which is unchanged).
 * Uses workplace timezone, structured dated exceptions and confirmations.
 */
export function strictDatedCoverage(av: WeeklyAvailability | undefined, shift: InstantInterval, timezone: string): DatedCoverage {
  const totalMs = intervalMs(shift);
  if (!av) return { status: "needs_confirmation", coveredMs: 0, totalMs, reasons: ["No availability provided"] };
  // Split the shift into local-day segments in the workplace timezone.
  const segments: { date: string; weekday: number; startMin: number; endMin: number }[] = [];
  let cursor = new Date(shift.startsAt).getTime();
  const end = new Date(shift.endsAt).getTime();
  while (cursor < end) {
    const p = zonedParts(new Date(cursor), timezone);
    const segEnd = Math.min(end, cursor + (1440 - p.minutes) * 60_000);
    segments.push({ date: p.date, weekday: p.weekday, startMin: p.minutes, endMin: p.minutes + (segEnd - cursor) / 60_000 });
    cursor = segEnd;
  }
  let covered = 0, sawUnknown = false, sawPartial = false;
  const reasons: string[] = [];
  for (const seg of segments) {
    const lenMs = (seg.endMin - seg.startMin) * 60_000;
    const ex = av.exceptions.find((x) => x.date === seg.date && x.kind !== undefined && x.kind !== "note_only");
    // Legacy {date,note} exceptions carry no machine times: they make the day unknown, not unavailable.
    const legacy = av.exceptions.some((x) => x.date === seg.date && (x.kind === undefined || x.kind === "note_only"));
    if (ex?.kind === "unavailable" || ex?.kind === "leave") { reasons.push(`${seg.date}: on ${ex.kind}`); continue; }
    if (ex?.kind === "available" && ex.startsAtMinutes !== undefined && ex.endsAtMinutes !== undefined) {
      if (ex.startsAtMinutes <= seg.startMin && ex.endsAtMinutes >= seg.endMin) covered += lenMs;
      else { sawPartial = true; reasons.push(`${seg.date}: dated availability only partly covers this shift`); }
      continue;
    }
    const weekday = WEEKDAYS[seg.weekday]!;
    const conf = av.confirmations.find((c) => c.day === weekday && c.start <= seg.startMin && c.end >= seg.endMin);
    if (conf) { if (conf.available) covered += lenMs; else reasons.push(`${seg.date}: confirmed unavailable for this time`); continue; }
    const day = av.days[weekday];
    if (legacy || !day || day.status === "unknown") { sawUnknown = true; reasons.push(`${seg.date}: availability not confirmed`); continue; }
    if (day.status === "unavailable") { reasons.push(`${seg.date}: unavailable`); continue; }
    const block = day.blocks.find((b) => b.start <= seg.startMin && b.end !== null && b.end >= seg.endMin);
    if (block) { covered += lenMs; continue; }
    const open = day.blocks.find((b) => b.start <= seg.startMin && b.end === null);
    if (open) { sawUnknown = true; reasons.push(`${seg.date}: finish time unconfirmed`); continue; }
    if (day.blocks.some((b) => b.end !== null && b.start < seg.endMin && b.end > seg.startMin)) { sawPartial = true; reasons.push(`${seg.date}: only partly available`); }
    else reasons.push(`${seg.date}: outside stated availability`);
  }
  const status: DatedCoverageStatus = covered >= totalMs ? "fully_covers" : covered > 0 || sawPartial ? "partly_covers" : sawUnknown ? "needs_confirmation" : "unavailable";
  return { status, coveredMs: covered, totalMs, reasons: [...new Set(reasons)] };
}

export interface InternalOption {
  employeeId: string;
  name: string;
  status: "eligible_full" | "eligible_partial" | "unavailable" | "needs_confirmation" | "unverified";
  coverage: DatedCoverage;
  reasons: string[];
  costCentsEstimate?: number;
}

/** Internal coverage review. Coworker-private data is never included — only status/reasons for this shift. */
export function internalOption(employee: Employee, shift: ShiftDemand, allAssignments: { employeeId: string; shiftId: string; startsAt: string; endsAt: string }[], hourlyRateCents?: number): InternalOption {
  const reasons: string[] = [];
  let unverified = false;
  if (new Date(employee.startDate).getTime() > new Date(shift.startsAt).getTime() || (employee.endDate && new Date(employee.endDate).getTime() < new Date(shift.endsAt).getTime())) reasons.push("Employment dates do not cover this shift");
  if (employee.status !== "active") reasons.push(`Employee is ${employee.status}, not active`);
  if (employee.workplaceIds.length && !employee.workplaceIds.includes(shift.workplaceId)) reasons.push("Not assigned to this workplace");
  const missingSkills = shift.requiredSkills.filter((s) => !employee.skills.some((x) => x.toLowerCase() === s.toLowerCase()));
  if (missingSkills.length) reasons.push(`Missing required skill: ${missingSkills.join(", ")}`);
  for (const q of shift.requiredQualifications) {
    const fact = employee.qualifications.find((x) => x.name.toLowerCase() === q.toLowerCase());
    if (!fact) reasons.push(`Required qualification not on record: ${q}`);
    else if (fact.expiresAt && new Date(fact.expiresAt).getTime() < new Date(shift.startsAt).getTime()) reasons.push(`Qualification expired: ${q}`);
    else if (!fact.expiresAt) { unverified = true; reasons.push(`Qualification currency unverified: ${q}`); }
  }
  const leave = employee.leave.find((l) => l.status === "approved" && overlaps(l, shift));
  if (leave) reasons.push("Approved leave covers this shift");
  const conflict = allAssignments.find((a) => a.employeeId === employee.id && a.shiftId !== shift.id && overlaps(a, shift));
  if (conflict) reasons.push("Already assigned to an overlapping shift");
  if (!employee.rulesVerified || employee.maxWeeklyHours === undefined) { unverified = true; reasons.push("Hours/rest rule compliance unverified"); }
  const coverage = strictDatedCoverage(employee.availability, shift, shift.timezone);
  reasons.push(...coverage.reasons);
  const fatal = reasons.some((r) => /Employment dates|not active|Not assigned|Missing required|not on record|expired|Approved leave|overlapping shift/.test(r));
  let status: InternalOption["status"];
  if (fatal || coverage.status === "unavailable") status = "unavailable";
  else if (unverified) status = "unverified";
  else if (coverage.status === "needs_confirmation") status = "needs_confirmation";
  else if (coverage.status === "partly_covers") status = "eligible_partial";
  else status = "eligible_full";
  const costCentsEstimate = hourlyRateCents ? Math.round((intervalMs(shift) / 3_600_000) * hourlyRateCents) : undefined;
  return { employeeId: employee.id, name: employee.fullName, status, coverage, reasons: [...new Set(reasons)], ...(costCentsEstimate !== undefined ? { costCentsEstimate } : {}) };
}
