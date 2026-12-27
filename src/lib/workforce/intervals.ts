/** Instant interval helpers: half-open [start, end), IANA timezone conversion. */

export interface InstantInterval {
  startsAt: string;
  endsAt: string;
}

const ms = (iso: string) => new Date(iso).getTime();
export const intervalMs = (i: InstantInterval) => Math.max(0, ms(i.endsAt) - ms(i.startsAt));
export const overlaps = (a: InstantInterval, b: InstantInterval) => ms(a.startsAt) < ms(b.endsAt) && ms(b.startsAt) < ms(a.endsAt);
export const overlapMs = (a: InstantInterval, b: InstantInterval) => Math.max(0, Math.min(ms(a.endsAt), ms(b.endsAt)) - Math.max(ms(a.startsAt), ms(b.startsAt)));

/** Merge overlapping/touching intervals for one person so they are counted once. */
export function mergeIntervals(list: InstantInterval[]): InstantInterval[] {
  const sorted = [...list].filter((i) => intervalMs(i) > 0).sort((a, b) => ms(a.startsAt) - ms(b.startsAt));
  const out: InstantInterval[] = [];
  for (const i of sorted) {
    const last = out.at(-1);
    if (last && ms(i.startsAt) <= ms(last.endsAt)) {
      if (ms(i.endsAt) > ms(last.endsAt)) last.endsAt = i.endsAt;
    } else out.push({ ...i });
  }
  return out;
}

/** A zone the browser and server can format. Invalid or empty values fall back to Sydney. */
export function displayTimeZone(timeZone: string | undefined): string {
  const zone = timeZone?.trim() || "Australia/Sydney";
  try {
    Intl.DateTimeFormat("en-AU", { timeZone: zone });
    return zone;
  } catch {
    return "Australia/Sydney";
  }
}

/** Parts of an instant in an IANA timezone. weekday: 0=Mon … 6=Sun. */
export function zonedParts(instant: string | Date, timeZone: string): { date: string; minutes: number; weekday: number } {
  const d = typeof instant === "string" ? new Date(instant) : instant;
  const parts = new Intl.DateTimeFormat("en-AU", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23", weekday: "short" }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const wdMap: Record<string, number> = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    minutes: Number(get("hour")) * 60 + Number(get("minute")),
    weekday: wdMap[get("weekday")] ?? 0,
  };
}

function tzOffsetMs(utcMs: number, timeZone: string): number {
  const p = zonedParts(new Date(utcMs), timeZone);
  const asUtc = Date.UTC(Number(p.date.slice(0, 4)), Number(p.date.slice(5, 7)) - 1, Number(p.date.slice(8, 10)), Math.floor(p.minutes / 60), p.minutes % 60);
  return asUtc - utcMs;
}

/**
 * Convert a local wall-clock date/time in an IANA zone to a UTC instant.
 * Iterates the zone offset; DST gaps resolve to the post-transition offset and
 * ambiguous times to one occurrence — callers needing a policy must check.
 */
export function zonedTimeToUtc(date: string, minutesOfDay: number, timeZone: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  let guess = Date.UTC(y!, m! - 1, d!, Math.floor(minutesOfDay / 60), minutesOfDay % 60);
  for (let n = 0; n < 3; n++) {
    const next = Date.UTC(y!, m! - 1, d!, Math.floor(minutesOfDay / 60), minutesOfDay % 60) - tzOffsetMs(guess, timeZone);
    if (next === guess) break;
    guess = next;
  }
  return new Date(guess);
}

export function addDaysToDate(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + days)).toISOString().slice(0, 10);
}

/** The instant of the next local midnight after `instant` in a zone (DST-correct: 23/24/25-hour days). */
export function nextLocalMidnight(instant: string | Date, timeZone: string): Date {
  const p = zonedParts(instant, timeZone);
  return zonedTimeToUtc(addDaysToDate(p.date, 1), 0, timeZone);
}

/** Instant for a local date + minutes-of-day (1440 = next midnight). */
export function localInstant(date: string, minutesOfDay: number, timeZone: string): Date {
  if (minutesOfDay >= 1440) return zonedTimeToUtc(addDaysToDate(date, 1), minutesOfDay - 1440, timeZone);
  return zonedTimeToUtc(date, minutesOfDay, timeZone);
}

/** Next occurrence of a weekday (0=Mon..6=Sun) on/after `from` in a zone, as a local date string. */
export function nextWeekdayDate(from: Date, weekday: number, timeZone: string): string {
  for (let add = 0; add < 8; add++) {
    const probe = new Date(from.getTime() + add * 86_400_000);
    const p = zonedParts(probe, timeZone);
    if (p.weekday === weekday) return p.date;
  }
  return zonedParts(from, timeZone).date;
}
