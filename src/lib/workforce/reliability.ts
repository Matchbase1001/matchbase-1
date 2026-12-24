/**
 * Reliability for people who have already worked shifts here, from what the
 * records show over the last 90 days: turning up (a clock-in or a timesheet
 * for each past rostered shift), being on time (clocked in no more than 5
 * minutes after the start), and not dropping shifts at the last minute
 * (withdrawn or declined within 24 hours of the start, after accepting).
 * Fewer than 3 past shifts shows as "new", not as a score.
 */
import type { AttendanceEvent, ShiftAssignment, Timesheet } from "@/lib/domain/workforce";

export interface Reliability {
  score: number | null;
  shifts: number;
  onTime: number;
  late: number;
  noShows: number;
  lateDrops: number;
  label: string;
}

const LATE_GRACE_MS = 5 * 60_000;
const WINDOW_MS = 90 * 86_400_000;

export function reliabilityFor(args: {
  employeeId: string;
  assignments: readonly ShiftAssignment[];
  attendance: readonly AttendanceEvent[];
  timesheets: readonly Timesheet[];
  now?: number;
}): Reliability {
  const now = args.now ?? Date.now();
  const mine = args.assignments.filter((a) => a.employeeId === args.employeeId && now - new Date(a.startsAt).getTime() < WINDOW_MS);
  const clockIns = args.attendance.filter((e) => e.employeeId === args.employeeId && e.kind === "clock_in");
  const sheets = args.timesheets.filter((t) => t.employeeId === args.employeeId && t.status !== "returned");
  let shifts = 0,
    onTime = 0,
    late = 0,
    noShows = 0,
    lateDrops = 0;
  for (const a of mine) {
    const start = new Date(a.startsAt).getTime();
    const end = new Date(a.endsAt).getTime();
    if ((a.status === "withdrawn" || a.status === "declined") && start > new Date(a.updatedAt).getTime() && start - new Date(a.updatedAt).getTime() < 24 * 3_600_000 && a.updatedAt < a.startsAt) {
      lateDrops++;
      continue;
    }
    if (!(a.status === "accepted" || a.status === "confirmed") || end > now) continue;
    shifts++;
    const punch = clockIns.find((e) => e.assignmentId === a.id || Math.abs(new Date(e.deviceAt).getTime() - start) < 3 * 3_600_000);
    const sheet = sheets.find((t) => t.assignmentId === a.id || (t.startsAt < a.endsAt && t.endsAt > a.startsAt));
    if (!punch && !sheet) {
      noShows++;
      continue;
    }
    if (punch && new Date(punch.deviceAt).getTime() - start > LATE_GRACE_MS) late++;
    else onTime++;
  }
  if (shifts + lateDrops < 3) return { score: null, shifts, onTime, late, noShows, lateDrops, label: shifts ? `New · ${shifts} shift${shifts === 1 ? "" : "s"}` : "New" };
  const score = Math.max(0, Math.min(100, Math.round(100 - 20 * noShows - 8 * lateDrops - 3 * late)));
  const parts = [`${shifts} shifts`, noShows ? `${noShows} no-show${noShows === 1 ? "" : "s"}` : "", late ? `${late} late` : "", lateDrops ? `${lateDrops} late drop${lateDrops === 1 ? "" : "s"}` : ""].filter(Boolean);
  return { score, shifts, onTime, late, noShows, lateDrops, label: `${score}/100 · ${parts.join(" · ")}` };
}
