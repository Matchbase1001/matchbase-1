/**
 * Daily break totals for a rostered stretch: paid and unpaid break minutes, and paid working hours.
 * Paid rest stays inside paid hours. Only the unpaid meal is taken out.
 */

export interface BreakLike {
  startsAt: string;
  endsAt: string;
  paid: boolean;
}

export interface BreakTotals {
  paidBreakMinutes: number;
  unpaidBreakMinutes: number;
  /** Rostered span, start to finish. */
  spanMinutes: number;
  /** Span less unpaid breaks. */
  paidWorkMinutes: number;
}

const minutesBetween = (a: string, b: string) => Math.max(0, Math.round((new Date(b).getTime() - new Date(a).getTime()) / 60_000));

export function breakTotals(breaks: readonly BreakLike[] | null | undefined, startsAt: string, endsAt: string): BreakTotals {
  return breakTotalsFromMinutes(
    minutesBetween(startsAt, endsAt),
    (breaks ?? []).filter((b) => b.paid).reduce((s, b) => s + minutesBetween(b.startsAt, b.endsAt), 0),
    (breaks ?? []).filter((b) => !b.paid).reduce((s, b) => s + minutesBetween(b.startsAt, b.endsAt), 0),
  );
}

export function breakTotalsFromMinutes(spanMinutes: number, paidBreakMinutes: number, unpaidBreakMinutes: number): BreakTotals {
  const unpaid = Math.min(Math.max(0, unpaidBreakMinutes), spanMinutes);
  return { paidBreakMinutes: Math.max(0, paidBreakMinutes), unpaidBreakMinutes: unpaid, spanMinutes, paidWorkMinutes: spanMinutes - unpaid };
}

export function hoursLabel(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m}m`;
  return m ? `${h}h ${m}m` : `${h}h`;
}

/** "30 min unpaid · 20 min paid break · 6h 30m paid hours" */
export function formatBreakTotals(t: BreakTotals): string {
  const parts: string[] = [];
  if (t.unpaidBreakMinutes) parts.push(`${t.unpaidBreakMinutes} min unpaid break`);
  if (t.paidBreakMinutes) parts.push(`${t.paidBreakMinutes} min paid break`);
  if (!parts.length) parts.push("No break");
  parts.push(`${hoursLabel(t.paidWorkMinutes)} paid hours`);
  return parts.join(" · ");
}
