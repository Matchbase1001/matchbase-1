/**
 * Planned roster breaks are not evidence that a break was taken.
 * Unpaid time is deducted only from recorded actual unpaid breaks, once.
 */

export interface TimedBreak {
  startsAt: string;
  endsAt: string;
  paid: boolean;
}

export interface BreakReconciliation {
  /** Unpaid minutes that may reduce payable time. */
  unpaidMinutes: number;
  /** Paid rest minutes. These stay paid and are not converted to unpaid. */
  paidMinutes: number;
  missedUnpaid: boolean;
  reason: string;
}

function minutesOf(breaks: readonly TimedBreak[], paid: boolean): number {
  return breaks
    .filter((b) => b.paid === paid)
    .reduce((sum, b) => sum + Math.max(0, Math.round((new Date(b.endsAt).getTime() - new Date(b.startsAt).getTime()) / 60_000)), 0);
}

export function reconcileBreaks(input: {
  planned: readonly TimedBreak[];
  actual: readonly TimedBreak[] | null;
  /** Explicit attestation that the planned unpaid meal was taken. */
  attestedUnpaid?: boolean;
}): BreakReconciliation {
  const plannedUnpaid = minutesOf(input.planned, false);
  const plannedPaid = minutesOf(input.planned, true);
  if (!input.actual) {
    if (input.attestedUnpaid && plannedUnpaid > 0) {
      return {
        unpaidMinutes: plannedUnpaid,
        paidMinutes: plannedPaid,
        missedUnpaid: false,
        reason: "The employee attested the planned unpaid meal. It is deducted once. Paid rest stays paid.",
      };
    }
    return {
      unpaidMinutes: 0,
      paidMinutes: plannedPaid,
      missedUnpaid: plannedUnpaid > 0,
      reason:
        plannedUnpaid > 0
          ? "The unpaid meal is only planned. It was not deducted from worked time."
          : "No actual unpaid break was recorded.",
    };
  }
  return {
    unpaidMinutes: minutesOf(input.actual, false),
    paidMinutes: minutesOf(input.actual, true),
    missedUnpaid: plannedUnpaid > 0 && minutesOf(input.actual, false) === 0,
    reason: "Actual recorded breaks are used once. Planned breaks are not added again. Paid rest is not treated as unpaid.",
  };
}
