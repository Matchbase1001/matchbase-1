import { beforeEach, describe, expect, it } from "vitest";
import { resetSandboxPaymentState, SandboxPaymentProvider } from "@/lib/payroll/payment/sandbox-provider";
import { payRunAlreadySettled, reconcilePaymentEvent } from "@/lib/payroll/payment/reconcile";
import { PaymentProviderError } from "@/lib/payroll/payment/types";
import type { PaymentSubmission } from "@/lib/domain/workforce";

describe("sandbox payment provider", () => {
  beforeEach(() => {
    resetSandboxPaymentState();
  });

  it("honours idempotency keys (no double create)", async () => {
    const first = await SandboxPaymentProvider.submitPayRun({
      payRunId: "pay1",
      orgId: "org1",
      amountCents: 10_000,
      idempotencyKey: "idem-1",
      channel: "sandbox",
      simulate: "success",
    });
    const second = await SandboxPaymentProvider.submitPayRun({
      payRunId: "pay1",
      orgId: "org1",
      amountCents: 10_000,
      idempotencyKey: "idem-1",
      channel: "sandbox",
      simulate: "success",
    });
    expect(second.providerRef).toBe(first.providerRef);
    expect(second.status).toBe("settled");
  });

  it("timeout does not settle and retry with same key does not double-pay", async () => {
    const timed = await SandboxPaymentProvider.submitPayRun({
      payRunId: "pay2",
      orgId: "org1",
      amountCents: 5_000,
      idempotencyKey: "idem-timeout",
      channel: "sandbox",
      simulate: "timeout",
    });
    expect(timed.status).toBe("timed_out");

    const retry = await SandboxPaymentProvider.submitPayRun({
      payRunId: "pay2",
      orgId: "org1",
      amountCents: 5_000,
      idempotencyKey: "idem-timeout",
      channel: "sandbox",
      simulate: "success",
    });
    // Same idempotency key returns original timed_out result — never a second settle.
    expect(retry.status).toBe("timed_out");
    expect(retry.providerRef).toBe(timed.providerRef);
  });

  it("refuses live channel", async () => {
    await expect(
      SandboxPaymentProvider.submitPayRun({
        payRunId: "pay3",
        orgId: "org1",
        amountCents: 1_000,
        idempotencyKey: "idem-live",
        channel: "live",
      }),
    ).rejects.toBeInstanceOf(PaymentProviderError);
  });

  it("reconcile ignores duplicate settles", () => {
    const submissions: PaymentSubmission[] = [
      {
        id: "ps1",
        orgId: "org1",
        payRunId: "pay1",
        idempotencyKey: "k1",
        channel: "sandbox",
        status: "settled",
        amountCents: 1000,
        providerRef: "ref1",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
        settledAt: "2026-01-01T00:00:00.000Z",
      },
    ];
    const result = reconcilePaymentEvent(submissions, {
      providerRef: "ref1",
      idempotencyKey: "k1",
      kind: "settled",
      status: "settled",
      at: "2026-01-02T00:00:00.000Z",
    });
    expect(result.outcome).toBe("duplicate_settle");
    expect(payRunAlreadySettled(submissions, "pay1")).toBe(true);
  });
});
