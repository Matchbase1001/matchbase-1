"use server";

/**
 * Sandbox payment / STP / super actions.
 * Gated: payroll:approve + explicit confirmSandbox: true.
 * Live channel refused unless pack.status === "reviewed" (none today).
 */

import { revalidatePath } from "next/cache";
import { requireEmployer } from "@/server/auth/session";
import { requireUnlocked } from "@/server/auth/passcode";
import { commit } from "@/server/demo/store";
import { newId } from "@/server/util/ids";
import { run as runAction, UserFacingError, type ActionResult } from "./result";
import { withLivePayrollSession } from "@/server/payroll/live-workspace";

async function run<T>(fn: () => Promise<T> | T): Promise<ActionResult<T>> {
  return runAction(() => withLivePayrollSession(fn));
}
import { wf, workforceAudit } from "@/server/services/workforce";
import { getRulePackById } from "@/lib/payroll/rule-packs/registry";
import { isLiveEligibleStatus } from "@/lib/payroll/rule-packs/types";
import { SandboxPaymentProvider } from "@/lib/payroll/payment/sandbox-provider";
import { findSubmissionByIdempotency, payRunAlreadySettled, reconcilePaymentEvent } from "@/lib/payroll/payment/reconcile";
import { PaymentProviderError } from "@/lib/payroll/payment/types";
import { submitStpSandbox, StpSandboxError, toStpSubmissionFields } from "@/lib/payroll/reporting/stp-sandbox";
import { submitSuperSandbox, SuperSandboxError, toSuperSandboxFields } from "@/lib/payroll/reporting/super-sandbox";
import type { PayrollChannel } from "@/lib/domain/workforce";

const now = () => new Date().toISOString();

function assertSandboxConfirm(confirmSandbox: boolean) {
  if (!confirmSandbox) {
    throw new UserFacingError("Sandbox actions require explicit confirmSandbox: true. This never moves real money or lodges with the ATO.");
  }
}

function assertChannelAllowed(channel: PayrollChannel, rulePackId: string) {
  if (channel === "sandbox") return;
  const pack = getRulePackById(rulePackId);
  if (!pack || !isLiveEligibleStatus(pack.status)) {
    throw new UserFacingError(
      `Live channel refused: rule pack “${rulePackId}” is not reviewed. Live pay/STP/super stay gated until compliance sign-off.`,
    );
  }
  throw new UserFacingError("Live payment/STP/super channel is not connected. Use sandbox with confirmSandbox: true for demos only.");
}

/** Submit a finalised pay run through the sandbox payment provider (never real money). */
export async function submitSandboxPayment(input: {
  payRunId: string;
  confirmSandbox: boolean;
  /** Defaults to payRunId-based key for retries. */
  idempotencyKey?: string;
  simulate?: "success" | "failure" | "timeout";
  channel?: PayrollChannel;
}): Promise<ActionResult<{ submissionId: string; status: string }>> {
  return run(async () => {
    const ctx = await requireEmployer("payroll:approve");
    await requireUnlocked(ctx);
    assertSandboxConfirm(input.confirmSandbox);
    const channel = input.channel ?? "sandbox";
    const state = wf();
    state.paymentSubmissions ??= [];
    const runRec = state.payRuns!.find((p) => p.id === input.payRunId && p.orgId === ctx.org.id);
    if (!runRec) throw new UserFacingError("Pay run not found.");
    if (runRec.status !== "finalised") throw new UserFacingError("Only a finalised pay run can be submitted for sandbox payment. Finalise ≠ paid.");
    assertChannelAllowed(channel, runRec.rulePackId);

    const idempotencyKey = input.idempotencyKey?.trim() || `sandbox-pay:${runRec.id}`;
    const existing = findSubmissionByIdempotency(state.paymentSubmissions, idempotencyKey);
    if (existing) {
      return { submissionId: existing.id, status: existing.status };
    }
    if (payRunAlreadySettled(state.paymentSubmissions, runRec.id) && input.simulate !== "failure") {
      throw new UserFacingError("This pay run already has a settled sandbox payment. Duplicate settle is blocked.");
    }

    let result;
    try {
      result = await SandboxPaymentProvider.submitPayRun({
        payRunId: runRec.id,
        orgId: ctx.org.id,
        amountCents: runRec.totals.netCents,
        idempotencyKey,
        channel,
        simulate: input.simulate ?? "success",
      });
    } catch (e) {
      if (e instanceof PaymentProviderError) throw new UserFacingError(e.message);
      throw e;
    }

    const at = now();
    const submission = {
      id: newId("psb"),
      orgId: ctx.org.id,
      payRunId: runRec.id,
      idempotencyKey,
      channel,
      status: result.status,
      amountCents: runRec.totals.netCents,
      providerRef: result.providerRef,
      failureReason: result.submission.failureReason,
      settledAt: result.submission.settledAt,
      createdAt: at,
      updatedAt: at,
    };
    state.paymentSubmissions.unshift(submission);
    workforceAudit(ctx.org.id, ctx.user.id, "payment.sandbox_submitted", submission.id, `${result.status} net ${runRec.totals.netCents} (never real money)`);
    commit();
    revalidatePath("/employer/payroll/pay-runs");
    return { submissionId: submission.id, status: submission.status };
  });
}

/** Apply a verified sandbox webhook/event without double-settling. */
export async function reconcileSandboxPaymentEvent(input: {
  providerRef: string;
  idempotencyKey: string;
  confirmSandbox: boolean;
  signature?: string;
}): Promise<ActionResult<{ outcome: string }>> {
  return run(async () => {
    const ctx = await requireEmployer("payroll:approve");
    assertSandboxConfirm(input.confirmSandbox);
    const state = wf();
    state.paymentSubmissions ??= [];
    const event = SandboxPaymentProvider.verifyWebhook(
      { providerRef: input.providerRef, idempotencyKey: input.idempotencyKey },
      input.signature ?? "sandbox_demo_sig",
    );
    if (!event) throw new UserFacingError("Sandbox webhook verification failed.");
    const owned = state.paymentSubmissions.filter((s) => s.orgId === ctx.org.id);
    const result = reconcilePaymentEvent(owned, event);
    if (result.outcome === "updated" || result.outcome === "duplicate_settle") {
      commit();
    }
    return { outcome: result.outcome };
  });
}

/** STP sandbox submit — can return rejection requiring correction. Never invents live ATO acceptance. */
export async function submitSandboxStp(input: {
  payRunId: string;
  confirmSandbox: boolean;
  idempotencyKey?: string;
  simulate?: "accept" | "reject";
  correctsProviderRef?: string;
  channel?: PayrollChannel;
}): Promise<ActionResult<{ submissionId: string; status: string; label: string }>> {
  return run(async () => {
    const ctx = await requireEmployer("payroll:approve");
    await requireUnlocked(ctx);
    assertSandboxConfirm(input.confirmSandbox);
    const channel = input.channel ?? "sandbox";
    const state = wf();
    state.stpSubmissions ??= [];
    const runRec = state.payRuns!.find((p) => p.id === input.payRunId && p.orgId === ctx.org.id);
    if (!runRec) throw new UserFacingError("Pay run not found.");
    if (runRec.status !== "finalised") throw new UserFacingError("STP sandbox submit requires a finalised pay run. Finalise ≠ lodged.");
    assertChannelAllowed(channel, runRec.rulePackId);

    const idempotencyKey =
      input.idempotencyKey?.trim() ||
      (input.correctsProviderRef ? `sandbox-stp-corr:${runRec.id}:${input.correctsProviderRef}` : `sandbox-stp:${runRec.id}`);

    const prior = state.stpSubmissions.find((s) => s.idempotencyKey === idempotencyKey && s.orgId === ctx.org.id);
    if (prior) return { submissionId: prior.id, status: prior.status, label: prior.label };

    let result;
    try {
      result = submitStpSandbox({
        payRunId: runRec.id,
        orgId: ctx.org.id,
        idempotencyKey,
        channel,
        correctsProviderRef: input.correctsProviderRef,
        simulate: input.simulate ?? (input.correctsProviderRef ? "accept" : "reject"),
      });
    } catch (e) {
      if (e instanceof StpSandboxError) throw new UserFacingError(e.message);
      throw e;
    }

    const at = now();
    const fields = toStpSubmissionFields(
      {
        payRunId: runRec.id,
        orgId: ctx.org.id,
        idempotencyKey,
        channel,
        correctsProviderRef: input.correctsProviderRef,
      },
      result,
    );
    const submission = { id: newId("stp"), orgId: ctx.org.id, ...fields, createdAt: at, updatedAt: at };
    state.stpSubmissions.unshift(submission);
    workforceAudit(ctx.org.id, ctx.user.id, "stp.sandbox_submitted", submission.id, `${submission.status} — ${submission.label}`);
    commit();
    revalidatePath("/employer/payroll/stp");
    return { submissionId: submission.id, status: submission.status, label: submission.label };
  });
}

/** Super sandbox submit — separate from wage payment. */
export async function submitSandboxSuper(input: {
  payRunId: string;
  confirmSandbox: boolean;
  idempotencyKey?: string;
  simulate?: "accept" | "reject";
  channel?: PayrollChannel;
}): Promise<ActionResult<{ submissionId: string; status: string; label: string }>> {
  return run(async () => {
    const ctx = await requireEmployer("payroll:approve");
    await requireUnlocked(ctx);
    assertSandboxConfirm(input.confirmSandbox);
    const channel = input.channel ?? "sandbox";
    const state = wf();
    state.superSandboxSubmissions ??= [];
    const runRec = state.payRuns!.find((p) => p.id === input.payRunId && p.orgId === ctx.org.id);
    if (!runRec) throw new UserFacingError("Pay run not found.");
    if (runRec.status !== "finalised") throw new UserFacingError("Super sandbox submit requires a finalised pay run.");
    assertChannelAllowed(channel, runRec.rulePackId);
    if (runRec.totals.superCents <= 0) throw new UserFacingError("This pay run has no super amount to submit.");

    const idempotencyKey = input.idempotencyKey?.trim() || `sandbox-super:${runRec.id}`;
    const prior = state.superSandboxSubmissions.find((s) => s.idempotencyKey === idempotencyKey && s.orgId === ctx.org.id);
    if (prior) return { submissionId: prior.id, status: prior.status, label: prior.label };

    let result;
    try {
      result = submitSuperSandbox({
        payRunId: runRec.id,
        orgId: ctx.org.id,
        amountCents: runRec.totals.superCents,
        idempotencyKey,
        channel,
        simulate: input.simulate ?? "accept",
      });
    } catch (e) {
      if (e instanceof SuperSandboxError) throw new UserFacingError(e.message);
      throw e;
    }

    const at = now();
    const fields = toSuperSandboxFields(
      {
        payRunId: runRec.id,
        orgId: ctx.org.id,
        amountCents: runRec.totals.superCents,
        idempotencyKey,
        channel,
      },
      result,
    );
    const submission = { id: newId("ssb"), orgId: ctx.org.id, ...fields, createdAt: at, updatedAt: at };
    state.superSandboxSubmissions.unshift(submission);
    // Keep honest demo labels on the pay run's Automatic Super state when accepted in sandbox.
    if (result.status === "accepted") {
      runRec.superPayment = {
        status: "paid",
        submittedAt: at,
        paidAt: at,
        maskedDestination: "sandbox (demo — not lodged with any fund)",
      };
      runRec.updatedAt = at;
    }
    workforceAudit(ctx.org.id, ctx.user.id, "super.sandbox_submitted", submission.id, `${submission.status} — ${submission.label}`);
    commit();
    revalidatePath("/employer/payroll/super");
    revalidatePath("/employer/payroll/stp");
    return { submissionId: submission.id, status: submission.status, label: submission.label };
  });
}
