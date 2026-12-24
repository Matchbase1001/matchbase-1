import "server-only";
import { emptyAvailability } from "@/lib/domain/time";
import type { WeeklyAvailability } from "@/lib/domain/types";
import type { Employee } from "@/lib/domain/workforce";
import { db } from "@/server/demo/store";
import { wf } from "@/server/services/workforce";
import { UserFacingError } from "@/server/actions/result";

function ownsEmployment(employee: Employee, userId: string, candidateId?: string): boolean {
  return employee.userId === userId || Boolean(candidateId && employee.candidateId === candidateId);
}

export interface UnavailableDateInput {
  date: string;
  /** Minutes after midnight. Both absent means the whole day. */
  startMinutes?: number | null;
  endMinutes?: number | null;
  note?: string;
}

/** Shared by the website and the phone app: replace this person's blocked dates for one workplace. */
export function applyUnavailableDates(employee: Employee, entries: UnavailableDateInput[], today: string): void {
  if (!Array.isArray(entries) || entries.length > 200) throw new UserFacingError("Add up to 200 unavailable dates.");
  const clean: NonNullable<WeeklyAvailability["exceptions"]> = [];
  const seen = new Set<string>();
  for (const e of entries) {
    if (!e || typeof e.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(e.date) || Number.isNaN(new Date(`${e.date}T00:00:00Z`).getTime())) {
      throw new UserFacingError("Choose a date for each unavailable day.");
    }
    if (e.date < today) continue;
    const whole = e.startMinutes == null && e.endMinutes == null;
    const start = whole ? undefined : Math.round(Number(e.startMinutes));
    const end = whole ? undefined : Math.round(Number(e.endMinutes));
    if (!whole && (!Number.isFinite(start) || !Number.isFinite(end) || start! < 0 || end! > 1440 || end! <= start!)) {
      throw new UserFacingError(`On ${e.date}, the unavailable time must finish after it starts.`);
    }
    const key = `${e.date}:${start ?? "day"}:${end ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    clean.push({ date: e.date, note: String(e.note ?? "").slice(0, 120), kind: "unavailable", startsAtMinutes: start, endsAtMinutes: end });
  }
  const base = employee.availability ?? emptyAvailability("Australia/Sydney");
  const kept = (base.exceptions ?? []).filter((x) => x.kind !== "unavailable");
  employee.availability = { ...base, exceptions: [...kept, ...clean].sort((a, b) => a.date.localeCompare(b.date)) };
  employee.updatedAt = new Date().toISOString();
  employee.version += 1;
}

export function ownedEmployment(employmentId: string, userId: string, candidateId?: string): Employee {
  const employee = (wf(db()).employees ?? []).find((item) => item.id === employmentId);
  if (!employee || !ownsEmployment(employee, userId, candidateId)) throw new UserFacingError("That workplace is not on your account.");
  if (employee.status === "ended" || employee.status === "inactive") throw new UserFacingError("This employment is no longer active.");
  return employee;
}

