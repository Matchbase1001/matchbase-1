/**
 * Certificates and licences with an expiry date (RSA, Working with Children
 * Check, first aid, forklift licence …) that have run out or will soon.
 * Reminders go at 30 days, 7 days and on the day they expire.
 */
import type { Employee } from "@/lib/domain/workforce";

export const EXPIRY_WARNING_DAYS = 30;
export const REMINDER_BUCKETS = [30, 7, 0] as const;

export interface ExpiringCredential {
  employeeId: string;
  name: string;
  userId?: string;
  credential: string;
  expiresOn: string;
  /** Negative once expired. */
  daysLeft: number;
  expired: boolean;
}

const dayNumber = (iso: string) => Math.floor(Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) / 86_400_000);

export function expiringCredentials(employees: readonly Employee[], today: string, withinDays = EXPIRY_WARNING_DAYS): ExpiringCredential[] {
  const out: ExpiringCredential[] = [];
  for (const e of employees) {
    if (e.status === "ended" || e.status === "inactive") continue;
    for (const q of e.qualifications ?? []) {
      if (!q.expiresAt) continue;
      const daysLeft = dayNumber(q.expiresAt) - dayNumber(today);
      if (daysLeft > withinDays) continue;
      out.push({ employeeId: e.id, name: e.fullName, userId: e.userId, credential: q.name, expiresOn: q.expiresAt.slice(0, 10), daysLeft, expired: daysLeft < 0 });
    }
  }
  return out.sort((a, b) => a.daysLeft - b.daysLeft || a.name.localeCompare(b.name));
}

/** Which reminder is due now (30, 7 or 0 days), or null when none. Expired ones keep the "0" reminder. */
export function reminderBucket(daysLeft: number): (typeof REMINDER_BUCKETS)[number] | null {
  if (daysLeft <= 0) return 0;
  if (daysLeft <= 7) return 7;
  if (daysLeft <= 30) return 30;
  return null;
}

export function expiryText(c: Pick<ExpiringCredential, "daysLeft" | "expired">): string {
  if (c.expired) return `expired ${-c.daysLeft} day${c.daysLeft === -1 ? "" : "s"} ago`;
  if (c.daysLeft === 0) return "expires today";
  return `expires in ${c.daysLeft} day${c.daysLeft === 1 ? "" : "s"}`;
}
