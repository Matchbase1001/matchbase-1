/**
 * Payment provider seam. Sandbox never moves real money.
 * Live channel requires a reviewed rule pack and is refused by gated actions today.
 */

import type { PaymentSubmission, PaymentSubmissionStatus, PayrollChannel } from "@/lib/domain/workforce";

export type PaymentProviderEventKind = "status" | "settled" | "failed" | "timed_out";

export interface PaymentProviderEvent {
  providerRef: string;
  idempotencyKey: string;
  kind: PaymentProviderEventKind;
  status: PaymentSubmissionStatus;
  at: string;
  failureReason?: string;
}

export interface SubmitPayRunInput {
  payRunId: string;
  orgId: string;
  amountCents: number;
  idempotencyKey: string;
  channel: PayrollChannel;
  /** Simulate sandbox outcomes for demos/tests. */
  simulate?: "success" | "failure" | "timeout";
}

export interface SubmitPayRunResult {
  providerRef: string;
  status: PaymentSubmissionStatus;
  submission: Omit<PaymentSubmission, "id" | "orgId" | "createdAt" | "updatedAt"> & {
    createdAt?: string;
    updatedAt?: string;
  };
}

export interface PaymentProvider {
  readonly id: string;
  readonly label: string;
  submitPayRun(input: SubmitPayRunInput): Promise<SubmitPayRunResult>;
  getStatus(providerRef: string): Promise<{ status: PaymentSubmissionStatus; failureReason?: string }>;
  verifyWebhook(payload: unknown, signature: string): PaymentProviderEvent | null;
}

export class PaymentProviderError extends Error {
  constructor(
    message: string,
    readonly code: "live_refused" | "not_reviewed" | "duplicate" | "invalid" | "sandbox_only",
  ) {
    super(message);
  }
}
