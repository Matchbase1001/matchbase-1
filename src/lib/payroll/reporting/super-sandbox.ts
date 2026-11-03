/**
 * Super guarantee sandbox adapter — separate submission workflow from wage payment / STP.
 * Demo labels only; never claims live fund lodging.
 */

import type { PayrollChannel, SuperSandboxSubmission, SuperSandboxSubmissionStatus } from "@/lib/domain/workforce";

export type SuperSandboxSimulate = "accept" | "reject";

export interface SuperSandboxSubmitInput {
  payRunId: string;
  orgId: string;
  amountCents: number;
  idempotencyKey: string;
  channel: PayrollChannel;
  simulate?: SuperSandboxSimulate;
}

export interface SuperSandboxSubmitResult {
  providerRef: string;
  status: SuperSandboxSubmissionStatus;
  rejectionReason?: string;
  label: string;
}

export class SuperSandboxError extends Error {
  constructor(
    message: string,
    readonly code: "live_refused" | "invalid",
  ) {
    super(message);
  }
}

type InternalSuper = {
  providerRef: string;
  idempotencyKey: string;
  payRunId: string;
  orgId: string;
  amountCents: number;
  status: SuperSandboxSubmissionStatus;
  rejectionReason?: string;
  label: string;
};

const byRef = new Map<string, InternalSuper>();
const byIdempotency = new Map<string, InternalSuper>();

function newRef() {
  return `sbx_sup_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
}

export function resetSuperSandboxState() {
  byRef.clear();
  byIdempotency.clear();
}

export function submitSuperSandbox(input: SuperSandboxSubmitInput): SuperSandboxSubmitResult {
  if (input.channel === "live") {
    throw new SuperSandboxError(
      "Live super channel is refused. Fund lodging requires credentials and reviewed compliance — sandbox never invents production acceptance.",
      "live_refused",
    );
  }
  if (!input.idempotencyKey?.trim()) {
    throw new SuperSandboxError("Idempotency key is required.", "invalid");
  }
  if (!Number.isSafeInteger(input.amountCents) || input.amountCents <= 0) {
    throw new SuperSandboxError("Super amount must be a positive integer cent value.", "invalid");
  }

  const existing = byIdempotency.get(input.idempotencyKey);
  if (existing) {
    return {
      providerRef: existing.providerRef,
      status: existing.status,
      rejectionReason: existing.rejectionReason,
      label: existing.label,
    };
  }

  const simulate = input.simulate ?? "accept";
  let status: SuperSandboxSubmissionStatus;
  let rejectionReason: string | undefined;
  let label: string;

  if (simulate === "reject") {
    status = "rejected";
    rejectionReason = "Sandbox simulated super rejection (demo — not lodged with any fund).";
    label = "Super sandbox rejected (demo)";
  } else {
    status = "accepted";
    label = "Super sandbox accepted (demo — not lodged with any fund)";
  }

  const providerRef = newRef();
  const row: InternalSuper = {
    providerRef,
    idempotencyKey: input.idempotencyKey,
    payRunId: input.payRunId,
    orgId: input.orgId,
    amountCents: input.amountCents,
    status,
    rejectionReason,
    label,
  };
  byRef.set(providerRef, row);
  byIdempotency.set(input.idempotencyKey, row);

  return { providerRef, status, rejectionReason, label };
}

export function toSuperSandboxFields(
  input: SuperSandboxSubmitInput,
  result: SuperSandboxSubmitResult,
): Pick<
  SuperSandboxSubmission,
  "payRunId" | "idempotencyKey" | "channel" | "status" | "amountCents" | "rejectionReason" | "providerRef" | "label"
> {
  return {
    payRunId: input.payRunId,
    idempotencyKey: input.idempotencyKey,
    channel: input.channel,
    status: result.status,
    amountCents: input.amountCents,
    rejectionReason: result.rejectionReason,
    providerRef: result.providerRef,
    label: result.label,
  };
}
