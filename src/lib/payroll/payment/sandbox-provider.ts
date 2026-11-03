/**
 * Sandbox payment provider — simulates processing, failures, and timeouts.
 * Idempotency keys are honoured. Never moves real money.
 */

import type { PaymentSubmissionStatus } from "@/lib/domain/workforce";
import type {
  PaymentProvider,
  PaymentProviderEvent,
  SubmitPayRunInput,
  SubmitPayRunResult,
} from "./types";
import { PaymentProviderError } from "./types";

type InternalJob = {
  providerRef: string;
  idempotencyKey: string;
  payRunId: string;
  orgId: string;
  amountCents: number;
  status: PaymentSubmissionStatus;
  failureReason?: string;
  createdAt: string;
  updatedAt: string;
  settledAt?: string;
};

const jobsByRef = new Map<string, InternalJob>();
const jobsByIdempotency = new Map<string, InternalJob>();

function nowIso() {
  return new Date().toISOString();
}

function newRef() {
  return `sbx_pay_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
}

export function resetSandboxPaymentState() {
  jobsByRef.clear();
  jobsByIdempotency.clear();
}

export const SandboxPaymentProvider: PaymentProvider = {
  id: "sandbox_au_v1",
  label: "Matchbase sandbox payment (never real money)",

  async submitPayRun(input: SubmitPayRunInput): Promise<SubmitPayRunResult> {
    if (input.channel === "live") {
      throw new PaymentProviderError(
        "Live payment channel is refused by the sandbox provider. Connect a real provider and a reviewed rule pack before live pay.",
        "live_refused",
      );
    }
    if (!input.idempotencyKey?.trim()) {
      throw new PaymentProviderError("Idempotency key is required.", "invalid");
    }
    if (!Number.isSafeInteger(input.amountCents) || input.amountCents <= 0) {
      throw new PaymentProviderError("Amount must be a positive integer cent value.", "invalid");
    }

    const existing = jobsByIdempotency.get(input.idempotencyKey);
    if (existing) {
      return {
        providerRef: existing.providerRef,
        status: existing.status,
        submission: {
          payRunId: existing.payRunId,
          idempotencyKey: existing.idempotencyKey,
          channel: "sandbox",
          status: existing.status,
          amountCents: existing.amountCents,
          providerRef: existing.providerRef,
          failureReason: existing.failureReason,
          settledAt: existing.settledAt,
        },
      };
    }

    const at = nowIso();
    const providerRef = newRef();
    let status: PaymentSubmissionStatus = "processing";
    let failureReason: string | undefined;
    let settledAt: string | undefined;

    const simulate = input.simulate ?? "success";
    if (simulate === "failure") {
      status = "failed";
      failureReason = "Sandbox simulated payment failure (no funds moved).";
    } else if (simulate === "timeout") {
      status = "timed_out";
      failureReason = "Sandbox simulated timeout — do not treat as paid; retry with the same idempotency key.";
    } else {
      status = "settled";
      settledAt = at;
    }

    const job: InternalJob = {
      providerRef,
      idempotencyKey: input.idempotencyKey,
      payRunId: input.payRunId,
      orgId: input.orgId,
      amountCents: input.amountCents,
      status,
      failureReason,
      createdAt: at,
      updatedAt: at,
      settledAt,
    };
    jobsByRef.set(providerRef, job);
    jobsByIdempotency.set(input.idempotencyKey, job);

    return {
      providerRef,
      status,
      submission: {
        payRunId: job.payRunId,
        idempotencyKey: job.idempotencyKey,
        channel: "sandbox",
        status: job.status,
        amountCents: job.amountCents,
        providerRef: job.providerRef,
        failureReason: job.failureReason,
        settledAt: job.settledAt,
      },
    };
  },

  async getStatus(providerRef: string) {
    const job = jobsByRef.get(providerRef);
    if (!job) return { status: "failed" as const, failureReason: "Unknown sandbox payment reference." };
    return { status: job.status, failureReason: job.failureReason };
  },

  verifyWebhook(payload: unknown, signature: string): PaymentProviderEvent | null {
    // Sandbox: accept only a well-formed payload with matching demo signature.
    if (signature !== "sandbox_demo_sig") return null;
    if (!payload || typeof payload !== "object") return null;
    const p = payload as Record<string, unknown>;
    if (typeof p.providerRef !== "string" || typeof p.idempotencyKey !== "string") return null;
    const job = jobsByRef.get(p.providerRef);
    if (!job || job.idempotencyKey !== p.idempotencyKey) return null;
    return {
      providerRef: job.providerRef,
      idempotencyKey: job.idempotencyKey,
      kind: job.status === "settled" ? "settled" : job.status === "timed_out" ? "timed_out" : job.status === "failed" ? "failed" : "status",
      status: job.status,
      at: nowIso(),
      failureReason: job.failureReason,
    };
  },
};
