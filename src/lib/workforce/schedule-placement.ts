import type { Weekday, WeeklyAvailability } from "@/lib/domain/types";
import { WEEKDAYS } from "@/lib/domain/types";
import { addDaysToDate, nextLocalMidnight, overlaps, zonedParts, zonedTimeToUtc } from "@/lib/workforce/intervals";

export type MinuteWindow = { start: number; end: number };

const WEEKDAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export function weekdayIndex(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  const js = new Date(Date.UTC(y!, (m ?? 1) - 1, d!)).getUTCDay();
  return (js + 6) % 7;
}

export function weekdayName(date: string): string {
  return WEEKDAY_NAMES[weekdayIndex(date)] ?? "that day";
}

function hhmm(mins: number): string {
  if (mins >= 1440) return "24:00";
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function givenName(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] || "This person";
}

function clampWindow(start: number, end: number): MinuteWindow | null {
  const s = Math.max(0, Math.min(1440, start));
  const e = Math.max(0, Math.min(1440, end));
  if (e <= s) return null;
  return { start: s, end: e };
}

function mergeWindows(list: MinuteWindow[]): MinuteWindow[] {
  const sorted = [...list].sort((a, b) => a.start - b.start || a.end - b.end);
  const out: MinuteWindow[] = [];
  for (const w of sorted) {
    const last = out.at(-1);
    if (last && w.start <= last.end) last.end = Math.max(last.end, w.end);
    else out.push({ ...w });
  }
  return out;
}

function addWindow(list: MinuteWindow[], start: number, end: number): MinuteWindow[] {
  const w = clampWindow(start, end);
  if (!w) return list;
  return mergeWindows([...list, w]);
}

function subtractWindow(list: MinuteWindow[], start: number, end: number): MinuteWindow[] {
  const cut = clampWindow(start, end);
  if (!cut) return list;
  const out: MinuteWindow[] = [];
  for (const w of list) {
    if (cut.end <= w.start || cut.start >= w.end) {
      out.push(w);
      continue;
    }
    if (cut.start > w.start) out.push({ start: w.start, end: cut.start });
    if (cut.end < w.end) out.push({ start: cut.end, end: w.end });
  }
  return mergeWindows(out);
}

function weeklyWindows(day: { status: string; blocks: { start: number; end: number | null }[] } | undefined): MinuteWindow[] {
  if (!day || day.status === "unknown") return [];
  if (day.status === "unavailable") return [{ start: 0, end: 1440 }];
  const closed = day.blocks.filter((b): b is { start: number; end: number } => b.end != null);
  const openEnded = day.blocks.some((b) => b.end == null);
  if (!closed.length) return openEnded ? [] : [{ start: 0, end: 1440 }];
  const sorted = [...closed].sort((a, b) => a.start - b.start);
  let cursor = 0;
  const gaps: MinuteWindow[] = [];
  for (const b of sorted) {
    if (b.start > cursor) gaps.push({ start: cursor, end: Math.min(1440, b.start) });
    cursor = Math.max(cursor, Math.min(1440, b.end));
  }
  if (cursor < 1440 && !openEnded) gaps.push({ start: cursor, end: 1440 });
  return mergeWindows(gaps.filter((g) => g.end > g.start));
}

/** Unavailable wall-clock windows for one local date. Unknown days stay empty. */
export function unavailableWindowsOnDate(av: WeeklyAvailability | undefined, date: string, nowMs = Date.now()): MinuteWindow[] {
  if (!av) return [];
  const weekday = WEEKDAYS[weekdayIndex(date)] as Weekday;
  const dated = (av.exceptions ?? []).filter((x) => x.date === date && x.kind && x.kind !== "note_only");
  const allDayOff = dated.find(
    (x) => (x.kind === "unavailable" || x.kind === "leave") && (x.startsAtMinutes == null || x.endsAtMinutes == null),
  );
  if (allDayOff) return [{ start: 0, end: 1440 }];

  let windows = weeklyWindows(av.days[weekday]);
  for (const ex of dated) {
    if ((ex.kind === "unavailable" || ex.kind === "leave") && ex.startsAtMinutes != null && ex.endsAtMinutes != null) {
      windows = addWindow(windows, ex.startsAtMinutes, ex.endsAtMinutes);
    } else if (ex.kind === "available" && ex.startsAtMinutes != null && ex.endsAtMinutes != null) {
      windows = subtractWindow(windows, ex.startsAtMinutes, ex.endsAtMinutes);
    }
  }
  const confs = (av.confirmations ?? [])
    .filter((c) => c.day === weekday && (!c.expiresAt || new Date(c.expiresAt).getTime() > nowMs))
    .sort((a, b) => a.confirmedAt.localeCompare(b.confirmedAt));
  for (const c of confs) {
    windows = c.available ? subtractWindow(windows, c.start, c.end) : addWindow(windows, c.start, c.end);
  }
  return windows;
}

export function isAllDayUnavailable(windows: MinuteWindow[]): boolean {
  return windows.some((w) => w.start <= 0 && w.end >= 1440);
}

/** Display line under “Unavailable”. */
export function formatUnavailableWindow(w: MinuteWindow): string {
  if (w.start <= 0 && w.end >= 1440) return "All day";
  return `${hhmm(w.start)} – ${hhmm(w.end)}`;
}

export function calendarDayDiff(from: string, to: string): number {
  const [ay, am, ad] = from.split("-").map(Number);
  const [by, bm, bd] = to.split("-").map(Number);
  return Math.round((Date.UTC(by!, (bm ?? 1) - 1, bd!) - Date.UTC(ay!, (am ?? 1) - 1, ad!)) / 86_400_000);
}

/** Keep local start/end clock times, including an overnight finish, on a new local date. */
export function retimedInterval(startsAt: string, endsAt: string, toDate: string, timeZone: string): { startsAt: string; endsAt: string } {
  const start = zonedParts(startsAt, timeZone);
  const end = zonedParts(endsAt, timeZone);
  const endOffset = calendarDayDiff(start.date, end.date);
  return {
    startsAt: zonedTimeToUtc(toDate, start.minutes, timeZone).toISOString(),
    endsAt: zonedTimeToUtc(addDaysToDate(toDate, endOffset), end.minutes, timeZone).toISOString(),
  };
}

export function unavailabilityConflict(input: {
  employeeName: string;
  availability?: WeeklyAvailability;
  startsAt: string;
  endsAt: string;
  timeZone: string;
  nowMs?: number;
}): string | null {
  const name = givenName(input.employeeName);
  let cursor = new Date(input.startsAt);
  const end = new Date(input.endsAt);
  if (!(cursor < end)) return null;
  while (cursor < end) {
    const p = zonedParts(cursor, input.timeZone);
    const next = nextLocalMidnight(cursor, input.timeZone);
    const segEnd = next.getTime() < end.getTime() ? next : end;
    if (segEnd.getTime() <= cursor.getTime()) break;
    const segEndParts = zonedParts(segEnd, input.timeZone);
    const segEndMin = segEndParts.date === p.date ? segEndParts.minutes : 1440;
    const windows = unavailableWindowsOnDate(input.availability, p.date, input.nowMs);
    for (const w of windows) {
      const s = Math.max(w.start, p.minutes);
      const e = Math.min(w.end, segEndMin);
      if (e > s) {
        const day = weekdayName(p.date);
        if (w.start <= 0 && w.end >= 1440) return `${name} is unavailable on ${day} all day.`;
        return `${name} is unavailable on ${day} from ${hhmm(w.start)}–${hhmm(w.end)}.`;
      }
    }
    cursor = segEnd;
  }
  return null;
}

export function assignmentOverlapMessage(
  employeeName: string,
  startsAt: string,
  endsAt: string,
  others: { startsAt: string; endsAt: string }[],
): string | null {
  const hit = others.some((o) => overlaps({ startsAt, endsAt }, o));
  if (!hit) return null;
  return `${givenName(employeeName)} already has a shift at that time.`;
}

export function placementConflict(input: {
  employeeName: string;
  availability?: WeeklyAvailability;
  startsAt: string;
  endsAt: string;
  timeZone: string;
  others: { startsAt: string; endsAt: string }[];
  nowMs?: number;
}): string | null {
  return (
    unavailabilityConflict(input) ??
    assignmentOverlapMessage(input.employeeName, input.startsAt, input.endsAt, input.others)
  );
}
