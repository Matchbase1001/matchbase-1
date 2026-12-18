import type { Tone } from "@contracts";
import type { CriterionStatus, EssentialOutcome } from "@domain/types";

export function formatDate(iso: string): string {
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso);
  return d.toLocaleDateString("en-AU", { day: "numeric", month: "short", year: d.getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
}

/** Interview times are shown in the time zone they were scheduled in, with the zone named. */
export function formatDateTime(iso: string, timeZone?: string): string {
  const opts: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone };
  try {
    return new Date(iso).toLocaleString("en-AU", opts) + (timeZone ? ` (${shortZone(timeZone)})` : "");
  } catch {
    return new Date(iso).toLocaleString("en-AU", { ...opts, timeZone: undefined });
  }
}

function shortZone(tz: string): string {
  return tz.split("/").pop()?.replace(/_/g, " ") ?? tz;
}

export function relativeTime(iso: string): string {
  const diff = Date.now() - Date.parse(iso);
  const future = diff < 0;
  const abs = Math.abs(diff);
  const m = Math.round(abs / 60_000);
  const h = Math.round(abs / 3_600_000);
  const d = Math.round(abs / 86_400_000);
  const text = m < 1 ? "just now" : m < 60 ? `${m} min` : h < 24 ? `${h} h` : d < 30 ? `${d} d` : formatDate(iso);
  if (text === "just now" || d >= 30) return text;
  return future ? `in ${text}` : `${text} ago`;
}

export const ESSENTIAL_TONE: Record<EssentialOutcome, Tone> = {
  meets: "positive",
  insufficient_info: "warning",
  needs_review: "primary",
  does_not_meet: "danger",
};

export const CRITERION_TONE: Record<CriterionStatus, Tone> = {
  met: "positive",
  partial: "warning",
  not_met: "danger",
  unknown: "neutral",
  needs_review: "primary",
};

export function pluralise(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}
