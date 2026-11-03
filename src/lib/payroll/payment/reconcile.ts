/**
 * Match provider events to payment_submissions without duplicate settles.
 */

import type { PaymentSubmission } from "@/lib/domain/workforce";
import type { PaymentProviderEvent } from "./types";

export type ReconcileResult =
  | { outcome: "ignored"; reason: string }
  | { outcome: "updated"; submission: PaymentSubmission; newlySettled: boolean }
  | { outcome: "duplicate_settle"; submission: PaymentSubmission };

/**
 * Apply a provider event to an existing submission list.
 * Settled submissions are never settled twice (idempotent).
 */
export function reconcilePaymentEvent(
  submissions: PaymentSubmission[],
  event: PaymentProviderEvent,
  nowIso = new Date().toISOString(),
): ReconcileResult {
  const submission =
    submissions.find((s) => s.providerRef === event.providerRef) ??
    submissions.find((s) => s.idempotencyKey === event.idempotencyKey);

  if (!submission) {
    return { outcome: "ignored", reason: "No matching payment submission for provider event." };
  }

  if (submission.status === "settled" && (event.status === "settled" || event.kind === "settled")) {
    return { outcome: "duplicate_settle", submission };
  }

  const newlySettled = event.status === "settled" && submission.status !== "settled";
  submission.status = event.status;
  submission.updatedAt = nowIso;
  if (event.failureReason) submission.failureReason = event.failureReason;
  if (newlySettled) submission.settledAt = event.at || nowIso;
  if (event.providerRef) submission.providerRef = event.providerRef;

  return { outcome: "updated", submission, newlySettled };
}

/** True when a pay run already has a non-failed sandbox settlement (block double pay). */
export function payRunAlreadySettled(submissions: PaymentSubmission[], payRunId: string): boolean {
  return submissions.some((s) => s.payRunId === payRunId && s.status === "settled" && s.channel === "sandbox");
}

/** Find an in-flight or settled submission for idempotent retries. */
export function findSubmissionByIdempotency(
  submissions: PaymentSubmission[],
  idempotencyKey: string,
): PaymentSubmission | undefined {
  return submissions.find((s) => s.idempotencyKey === idempotencyKey);
}
