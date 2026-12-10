/** Paid leave hours the employer has assigned. Not an accrual or an award calculation. */

export type PaidLeaveBucket = "annual" | "personal";

export function leaveBucket(kind: string): PaidLeaveBucket | null {
  if (kind === "annual") return "annual";
  if (kind === "sick" || kind === "carers") return "personal";
  return null;
}

export function leaveBucketLabel(bucket: PaidLeaveBucket): string {
  return bucket === "annual" ? "Annual leave" : "Personal leave";
}

export function roundLeaveHours(hours: number): number {
  return Math.round(hours * 10000) / 10000;
}

export function formatLeaveHours(hours: number): string {
  const rounded = roundLeaveHours(hours);
  return rounded.toFixed(4).replace(/0+$/, "").replace(/\.$/, "");
}

export function heldLeaveHours(
  leave: { kind: string; status: string; hours?: number }[],
  bucket: PaidLeaveBucket,
): number {
  const total = leave.reduce((sum, row) => {
    if (row.status !== "pending" && row.status !== "approved") return sum;
    if (leaveBucket(row.kind) !== bucket) return sum;
    return sum + (typeof row.hours === "number" && row.hours > 0 ? row.hours : 0);
  }, 0);
  return roundLeaveHours(total);
}

/** Assigned hours minus hours already pending or approved. Never below zero. */
export function remainingLeaveHours(assigned: number | undefined, held: number): number {
  const opening = typeof assigned === "number" && assigned > 0 ? assigned : 0;
  return roundLeaveHours(Math.max(0, opening - held));
}

export function leaveBalanceView(employee: {
  leave?: { kind: string; status: string; hours?: number }[];
  leaveBalances?: { annualHours?: number; personalHours?: number };
}) {
  const leave = employee.leave ?? [];
  const annualHeld = heldLeaveHours(leave, "annual");
  const personalHeld = heldLeaveHours(leave, "personal");
  const annualAssigned = employee.leaveBalances?.annualHours ?? 0;
  const personalAssigned = employee.leaveBalances?.personalHours ?? 0;
  return {
    annualAssigned,
    personalAssigned,
    annualHeld,
    personalHeld,
    annualRemaining: remainingLeaveHours(annualAssigned, annualHeld),
    personalRemaining: remainingLeaveHours(personalAssigned, personalHeld),
  };
}

function parseYmd(value: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) return null;
  const time = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isNaN(time) ? null : time;
}

/** Inclusive weekdays in a YYYY-MM-DD range. Weekends are not counted. */
export function weekdayCountInclusive(from: string, to: string): number {
  const start = parseYmd(from);
  const end = parseYmd(to);
  if (start == null || end == null || end < start) return 0;
  let count = 0;
  const cursor = new Date(start);
  while (cursor.getTime() <= end) {
    const day = cursor.getUTCDay();
    if (day !== 0 && day !== 6) count += 1;
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return count;
}

/**
 * Suggest request hours from the employee's own ordinary weekly hours.
 * Returns null when those hours are not recorded. Does not assume a standard day.
 */
export function suggestedLeaveHours(from: string, to: string, ordinaryHoursPerWeek: number | null | undefined): number | null {
  if (ordinaryHoursPerWeek == null || !(ordinaryHoursPerWeek > 0)) return null;
  const days = weekdayCountInclusive(from, to);
  if (!days) return null;
  return roundLeaveHours(days * (ordinaryHoursPerWeek / 5));
}
