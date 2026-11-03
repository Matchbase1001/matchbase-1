import { beforeEach, describe, expect, it } from "vitest";
import { resetStpSandboxState, submitStpSandbox, StpSandboxError } from "@/lib/payroll/reporting/stp-sandbox";
import { resetSuperSandboxState, submitSuperSandbox } from "@/lib/payroll/reporting/super-sandbox";

describe("STP sandbox reject → correct → accept", () => {
  beforeEach(() => {
    resetStpSandboxState();
    resetSuperSandboxState();
  });

  it("rejects on simulate reject, then correction accepts; idempotent resubmits", () => {
    const rejected = submitStpSandbox({
      payRunId: "pay1",
      orgId: "org1",
      idempotencyKey: "stp-1",
      channel: "sandbox",
      simulate: "reject",
    });
    expect(rejected.status).toBe("rejected");
    expect(rejected.rejectionCode).toBe("SANDBOX_VALIDATION");

    const again = submitStpSandbox({
      payRunId: "pay1",
      orgId: "org1",
      idempotencyKey: "stp-1",
      channel: "sandbox",
      simulate: "accept",
    });
    expect(again.status).toBe("rejected");
    expect(again.providerRef).toBe(rejected.providerRef);

    const corrected = submitStpSandbox({
      payRunId: "pay1",
      orgId: "org1",
      idempotencyKey: "stp-1-corr",
      channel: "sandbox",
      correctsProviderRef: rejected.providerRef,
      simulate: "accept",
    });
    expect(corrected.status).toBe("correction_accepted");
    expect(corrected.label).toMatch(/not lodged with ATO/i);
  });

  it("refuses live STP channel (never invents ATO acceptance)", () => {
    expect(() =>
      submitStpSandbox({
        payRunId: "pay1",
        orgId: "org1",
        idempotencyKey: "stp-live",
        channel: "live",
      }),
    ).toThrow(StpSandboxError);
  });

  it("super sandbox is a separate workflow with demo labels", () => {
    const result = submitSuperSandbox({
      payRunId: "pay1",
      orgId: "org1",
      amountCents: 2_400,
      idempotencyKey: "sup-1",
      channel: "sandbox",
    });
    expect(result.status).toBe("accepted");
    expect(result.label).toMatch(/not lodged/i);
  });
});
