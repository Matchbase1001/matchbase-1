/**
 * STP Phase 2 sandbox adapter.
 * Simulates submit / accept / reject / correction resubmit with idempotency.
 * Never invents ATO acceptance for the production (live) channel.
 */

import type { PayrollChannel, StpSubmission, StpSubmissionStatus } from "@/lib/domain/workforce";

export type StpSandboxSimulate = "accept" | "reject";

export interface StpSubmitInput {
  payRunId: string;
  orgId: string;
  idempotencyKey: string;
  channel: PayrollChannel;
  /** Prior rejected submission's providerRef to correct. */
  correctsProviderRef?: string;
  simulate?: StpSandboxSimulate;
}

export interface StpSubmitResult {
  providerRef: string;
  status: StpSubmissionStatus;
  rejectionCode?: string;
  rejectionReason?: string;
  label: string;
}

export class StpSandboxError extends Error {
  constructor(
    message: string,
    readonly code: "live_refused" | "invalid" | "unknown_correction",
  ) {
    super(message);
  }
}

type InternalStp = {
  providerRef: string;
  idempotencyKey: string;
  payRunId: string;
  orgId: string;
  status: StpSubmissionStatus;
  rejectionCode?: string;
  rejectionReason?: string;
  correctsProviderRef?: string;
  label: string;
};

const byRef = new Map<string, InternalStp>();
const byIdempotency = new Map<string, InternalStp>();

function newRef() {
  return `sbx_stp_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
}

export function resetStpSandboxState() {
  byRef.clear();
  byIdempotency.clear();
}

/**
 * Submit (or correction-resubmit) an STP payload in the sandbox.
 * Live channel always refused — never invent ATO acceptance for production.
 */
export function submitStpSandbox(input: StpSubmitInput): StpSubmitResult {
  if (input.channel === "live") {
    throw new StpSandboxError(
      "Live STP channel is refused. ATO lodging requires credentials and a reviewed compliance path — sandbox never invents production acceptance.",
      "live_refused",
    );
  }
  if (!input.idempotencyKey?.trim()) {
    throw new StpSandboxError("Idempotency key is required.", "invalid");
  }

  const existing = byIdempotency.get(input.idempotencyKey);
  if (existing) {
    return {
      providerRef: existing.providerRef,
      status: existing.status,
      rejectionCode: existing.rejectionCode,
      rejectionReason: existing.rejectionReason,
      label: existing.label,
    };
  }

  if (input.correctsProviderRef) {
    const prior = byRef.get(input.correctsProviderRef);
    if (!prior || prior.status !== "rejected") {
      throw new StpSandboxError("Correction requires a prior rejected STP submission (provider ref).", "unknown_correction");
    }
  }

  const simulate = input.simulate ?? "accept";
  let status: StpSubmissionStatus;
  let rejectionCode: string | undefined;
  let rejectionReason: string | undefined;
  let label: string;

  if (input.correctsProviderRef) {
    status = "correction_accepted";
    label = "STP sandbox correction accepted (demo — not lodged with ATO)";
  } else if (simulate === "reject") {
    status = "rejected";
    rejectionCode = "SANDBOX_VALIDATION";
    rejectionReason = "Sandbox simulated ATO rejection — correct and resubmit (demo only; not a real ATO response).";
    label = "STP sandbox rejection (demo — not lodged with ATO)";
  } else {
    status = "accepted";
    label = "STP sandbox accepted (demo — not lodged with ATO)";
  }

  const providerRef = newRef();
  const row: InternalStp = {
    providerRef,
    idempotencyKey: input.idempotencyKey,
    payRunId: input.payRunId,
    orgId: input.orgId,
    status,
    rejectionCode,
    rejectionReason,
    correctsProviderRef: input.correctsProviderRef,
    label,
  };
  byRef.set(providerRef, row);
  byIdempotency.set(input.idempotencyKey, row);

  return {
    providerRef,
    status,
    rejectionCode,
    rejectionReason,
    label,
  };
}

export function getStpSandboxStatus(providerRef: string): { status: StpSubmissionStatus; label: string } | null {
  const row = byRef.get(providerRef);
  if (!row) return null;
  return { status: row.status, label: row.label };
}

/** Map sandbox result onto persisted StpSubmission fields (caller assigns id/timestamps). */
export function toStpSubmissionFields(
  input: StpSubmitInput,
  result: StpSubmitResult,
): Pick<
  StpSubmission,
  | "payRunId"
  | "idempotencyKey"
  | "channel"
  | "status"
  | "rejectionCode"
  | "rejectionReason"
  | "correctsSubmissionId"
  | "providerRef"
  | "label"
> {
  return {
    payRunId: input.payRunId,
    idempotencyKey: input.idempotencyKey,
    channel: input.channel,
    status: result.status,
    rejectionCode: result.rejectionCode,
    rejectionReason: result.rejectionReason,
    correctsSubmissionId: input.correctsProviderRef,
    providerRef: result.providerRef,
    label: result.label,
  };
}
