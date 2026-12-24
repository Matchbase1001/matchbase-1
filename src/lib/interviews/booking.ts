/**
 * Self-booked interviews. The employer opens interview days for a job (date,
 * hours, slot length, people per slot); invited applicants pick a slot from a
 * private link. Built for bulk days like the BTS pop-up hiring: thousands of
 * applicants, a few hundred interviews, no back-and-forth.
 */
import { zonedTimeToUtc } from "@/lib/workforce/intervals";

export interface InterviewDay {
  id: string;
  orgId: string;
  jobId: string;
  /** Local date YYYY-MM-DD in timezone. */
  date: string;
  /** Minutes after local midnight. */
  start: number;
  end: number;
  slotMinutes: number;
  /** Applicants per slot (group interviews or several interviewers). */
  capacity: number;
  format: "video" | "phone" | "onsite";
  locationOrLink: string;
  interviewerIds: string[];
  timezone: string;
  createdAt: string;
}

export interface Slot {
  startsAt: string;
  endsAt: string;
  dayId: string;
}

export function slotsOf(day: InterviewDay): Slot[] {
  const out: Slot[] = [];
  for (let m = day.start; m + day.slotMinutes <= day.end; m += day.slotMinutes) {
    out.push({
      dayId: day.id,
      startsAt: zonedTimeToUtc(day.date, m, day.timezone).toISOString(),
      endsAt: zonedTimeToUtc(day.date, m + day.slotMinutes, day.timezone).toISOString(),
    });
  }
  return out;
}

export function validateDay(d: Pick<InterviewDay, "date" | "start" | "end" | "slotMinutes" | "capacity" | "locationOrLink">): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date)) return "Choose a date.";
  if (!(d.end > d.start)) return "The finish time must be after the start.";
  if (d.slotMinutes < 5 || d.slotMinutes > 240) return "Slots must be 5 minutes to 4 hours.";
  if (d.end - d.start < d.slotMinutes) return "The day is shorter than one slot.";
  if (d.capacity < 1 || d.capacity > 50) return "People per slot must be 1 to 50.";
  if (d.locationOrLink.trim().length < 2) return "Add the address, phone number or meeting link.";
  return null;
}
