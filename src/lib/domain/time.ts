import type { Minutes, Weekday, WeeklyAvailability, DayAvailability, AvailabilitySlot } from "./types";
import { WEEKDAYS } from "./types";

export const DAY_LABELS: Record<Weekday, { short: string; long: string; plural: string }> = {
  mon: { short: "Mon", long: "Monday", plural: "Mondays" },
  tue: { short: "Tue", long: "Tuesday", plural: "Tuesdays" },
  wed: { short: "Wed", long: "Wednesday", plural: "Wednesdays" },
  thu: { short: "Thu", long: "Thursday", plural: "Thursdays" },
  fri: { short: "Fri", long: "Friday", plural: "Fridays" },
  sat: { short: "Sat", long: "Saturday", plural: "Saturdays" },
  sun: { short: "Sun", long: "Sunday", plural: "Sundays" },
};

export function hm(h: number, m = 0): Minutes {
  return h * 60 + m;
}

/** 1200 -> "8 PM", 570 -> "9:30 AM". */
export function formatMinutes(min: Minutes): string {
  const normalised = ((min % 1440) + 1440) % 1440;
  const h24 = Math.floor(normalised / 60);
  const m = normalised % 60;
  const suffix = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return m === 0 ? `${h12} ${suffix}` : `${h12}:${String(m).padStart(2, "0")} ${suffix}`;
}

/** "HH:MM" <-> minutes, for form inputs. */
export function minutesToInput(min: Minutes): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function inputToMinutes(value: string): Minutes | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h > 24 || m > 59 || (h === 24 && m > 0)) return null;
  return h * 60 + m;
}

export function formatSlot(slot: AvailabilitySlot): string {
  return `${DAY_LABELS[slot.day].short} ${formatMinutes(slot.start)}–${formatMinutes(slot.end)}`;
}

export function slotHours(slot: { start: Minutes; end: Minutes }): number {
  return Math.max(0, slot.end - slot.start) / 60;
}

/** One block from midnight to midnight: the candidate is fully available that day. */
export function isAllDay(day: DayAvailability): boolean {
  return day.status === "available" && day.blocks.length === 1 && day.blocks[0].start === 0 && day.blocks[0].end === 1440;
}

/** Every weekday is available from midnight to midnight. */
export function isFullyAvailable(av: WeeklyAvailability): boolean {
  return WEEKDAYS.every((day) => isAllDay(av.days[day]));
}

/** Mark every day available all day, keeping timezone, hours, confirmations, and exceptions. */
export function fullyAvailableWeek(av: WeeklyAvailability): WeeklyAvailability {
  const days = { ...av.days };
  for (const day of WEEKDAYS) days[day] = { status: "available", blocks: [{ start: 0, end: 1440 }] };
  return { ...av, days };
}

export function emptyAvailability(timezone = "UTC"): WeeklyAvailability {
  const days = {} as Record<Weekday, DayAvailability>;
  for (const d of WEEKDAYS) days[d] = { status: "unknown", blocks: [] };
  return { timezone, days, confirmations: [], exceptions: [] };
}

/**
 * Validates untrusted availability input (from forms or clients) and returns
 * a normalised copy, or null if the shape is invalid. Prior slot
 * confirmations are preserved only when passed in explicitly.
 */
export function sanitizeAvailability(input: unknown, keep?: Pick<WeeklyAvailability, "confirmations" | "exceptions">): WeeklyAvailability | null {
  if (!input || typeof input !== "object") return null;
  const raw = input as Partial<WeeklyAvailability>;
  if (!raw.days || typeof raw.days !== "object") return null;
  const tz = typeof raw.timezone === "string" && /^[A-Za-z_/+\-0-9]{1,64}$/.test(raw.timezone) ? raw.timezone : "UTC";
  const out = emptyAvailability(tz);
  for (const d of WEEKDAYS) {
    const day = (raw.days as Record<string, unknown>)[d] as Partial<DayAvailability> | undefined;
    if (!day) continue;
    const status = day.status === "available" || day.status === "unavailable" || day.status === "unknown" ? day.status : null;
    if (!status) return null;
    if (status !== "available") {
      out.days[d] = { status, blocks: [] };
      continue;
    }
    const blocks = Array.isArray(day.blocks) ? day.blocks.slice(0, 6) : [];
    const clean = [];
    for (const b of blocks) {
      const start = Number(b?.start);
      const end = b?.end === null || b?.end === undefined ? null : Number(b.end);
      if (!Number.isInteger(start) || start < 0 || start >= 1440) return null;
      if (end !== null && (!Number.isInteger(end) || end <= start || end > 1440)) return null;
      clean.push({ start, end });
    }
    out.days[d] = { status, blocks: clean.sort((a, b) => a.start - b.start) };
  }
  const hours = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 80 ? Math.round(v) : undefined);
  out.maxWeeklyHours = hours(raw.maxWeeklyHours);
  out.minWeeklyHours = hours(raw.minWeeklyHours);
  if (out.maxWeeklyHours !== undefined && out.minWeeklyHours !== undefined && out.minWeeklyHours > out.maxWeeklyHours) return null;
  if (keep) {
    out.confirmations = keep.confirmations;
    out.exceptions = keep.exceptions;
  }
  return out;
}

export type SlotCoverage = { status: "available" } | { status: "unavailable"; reason: string } | { status: "unknown"; reason: string; openEndedFrom?: Minutes };

/**
 * Does the candidate's stated availability cover a required slot?
 * Open-ended blocks (no finish time) and unknown days yield "unknown",
 * never "unavailable" — missing information is not a failure.
 */
export function coversSlot(av: WeeklyAvailability | undefined, slot: AvailabilitySlot): SlotCoverage {
  if (!av) return { status: "unknown", reason: "No availability provided" };

  const confirmation = av.confirmations.find((c) => c.day === slot.day && c.start <= slot.start && c.end >= slot.end);
  if (confirmation) {
    return confirmation.available ? { status: "available" } : { status: "unavailable", reason: "Candidate confirmed they are not available for this time" };
  }

  const day = av.days[slot.day];
  if (!day || day.status === "unknown") {
    return { status: "unknown", reason: `${DAY_LABELS[slot.day].long} availability not provided` };
  }
  if (day.status === "unavailable") {
    return { status: "unavailable", reason: `Not available on ${DAY_LABELS[slot.day].plural}` };
  }

  if (day.blocks.length === 0) {
    return { status: "unknown", reason: `Available on ${DAY_LABELS[slot.day].plural}, but no times were given` };
  }

  for (const block of day.blocks) {
    if (block.start > slot.start) continue;
    if (block.end === null) {
      return {
        status: "unknown",
        reason: `Available on ${DAY_LABELS[slot.day].plural} from ${formatMinutes(block.start)} but no finish time given`,
        openEndedFrom: block.start,
      };
    }
    if (block.end >= slot.end) return { status: "available" };
  }

  const span = slot.end - slot.start;
  const bestOverlap = day.blocks.reduce((best, block) => {
    if (block.end === null) return best;
    const start = Math.max(block.start, slot.start);
    const end = Math.min(block.end, slot.end);
    return Math.max(best, end - start);
  }, 0);
  if (span > 0 && bestOverlap / span >= 0.75) return { status: "available" };

  const overlapsPartially = day.blocks.some((b) => b.start < slot.end && (b.end === null || b.end > slot.start));
  return {
    status: "unavailable",
    reason: overlapsPartially ? `Only partly available ${formatSlot(slot)}` : `Not available ${formatSlot(slot)}`,
  };
}

/** Total hours of stated (closed) availability in a week. */
export function totalAvailableHours(av: WeeklyAvailability): number {
  let total = 0;
  for (const d of WEEKDAYS) {
    const day = av.days[d];
    if (day.status !== "available") continue;
    for (const b of day.blocks) if (b.end !== null) total += (b.end - b.start) / 60;
  }
  return Math.round(total * 10) / 10;
}

export function summariseAvailability(av: WeeklyAvailability): string {
  const available = WEEKDAYS.filter((d) => av.days[d].status === "available");
  const unknown = WEEKDAYS.filter((d) => av.days[d].status === "unknown");
  if (available.length === 0 && unknown.length === 7) return "Availability not provided";
  if (available.length === 7) return "Available 7 days";
  const weekdays = ["mon", "tue", "wed", "thu", "fri"] as Weekday[];
  const weekend = ["sat", "sun"] as Weekday[];
  const parts: string[] = [];
  if (weekdays.every((d) => available.includes(d))) parts.push("Weekdays");
  else {
    const wd = weekdays.filter((d) => available.includes(d));
    if (wd.length) parts.push(wd.map((d) => DAY_LABELS[d].short).join(", "));
  }
  if (weekend.every((d) => available.includes(d))) parts.push("weekends");
  else {
    const we = weekend.filter((d) => available.includes(d));
    if (we.length) parts.push(we.map((d) => DAY_LABELS[d].short).join(", "));
  }
  const openEnded = WEEKDAYS.some((d) => av.days[d].blocks.some((b) => b.end === null));
  return `${parts.join(" + ") || "Limited"}${openEnded ? " · some finish times unconfirmed" : ""}`;
}
