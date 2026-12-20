"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Building2, X } from "lucide-react";
import { toast } from "sonner";
import {
  approveSuperPayment,
  rejectSuperPayment,
  resendSuperAuthCode,
  submitSuperForApproval,
} from "@/server/actions/workforce";
import { DEMO_PAYROLL_BANK } from "@/lib/payroll/settings-defaults";
import { audPlain } from "@/lib/payroll/super-batches";
import { cn } from "@/lib/utils";

export function SuperStatusBadge({ status }: { status: string }) {
  if (status === "Unpaid" || status === "Awaiting approval") {
    return (
      <span className="inline-flex rounded px-1.5 py-0.5 text-[11px] font-semibold tracking-wide text-[#974f0c] bg-[#fff0b3] dark:bg-warning-bg dark:text-warning-fg">
        {status === "Awaiting approval" ? "Awaiting approval" : "Unpaid"}
      </span>
    );
  }
  const label = status === "Paid" ? "Recorded (not lodged)" : status;
  return (
    <span className="inline-flex rounded border border-[#dfe1e6] bg-white px-1.5 py-0.5 text-[11px] font-medium text-[#42526e] dark:border-border dark:bg-surface dark:text-muted-foreground">
      {label}
    </span>
  );
}

/** Sidebar actions on Make payment: Submit for approval + SMS/email 2FA (demo). */
export function SuperSubmitPanel({
  payRunId,
  contributionCount,
  totalCents,
  submissionDate,
  canSubmit,
  showDemoBank = true,
}: {
  payRunId: string;
  contributionCount: number;
  totalCents: number;
  submissionDate: string;
  canSubmit: boolean;
  showDemoBank?: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [channel, setChannel] = useState<"sms" | "email">("sms");

  return (
    <aside className="rounded-lg border border-[#dfe1e6] bg-white p-5 shadow-sm dark:border-border dark:bg-surface">
      <h2 className="text-[15px] font-semibold text-[#172b4d] dark:text-foreground">Payment summary</h2>
      <div className="mt-4 flex items-baseline justify-between text-[14px] text-[#172b4d] dark:text-foreground">
        <span>
          {contributionCount} super contribution{contributionCount === 1 ? "" : "s"}
        </span>
        <span className="font-semibold tabular-nums">{audPlain(totalCents)}</span>
      </div>
      <div className="mt-1 flex items-baseline justify-between border-b border-[#ebecf0] pb-3 text-[14px] dark:border-border">
        <span className="font-semibold text-[#172b4d] dark:text-foreground">Total</span>
        <span className="font-semibold tabular-nums text-[#172b4d] dark:text-foreground">{audPlain(totalCents)}</span>
      </div>
      <dl className="mt-4 space-y-3 text-[13px]">
        <div className="flex justify-between gap-3">
          <dt className="text-[#6b7785]">Submission date</dt>
          <dd className="text-[#172b4d] dark:text-foreground">{submissionDate}</dd>
        </div>
      </dl>
      <div className="mt-4">
        <p className="text-[13px] font-semibold text-[#172b4d] dark:text-foreground">Pay from</p>
        {showDemoBank ? (
          <div className="mt-2 flex items-center gap-3 rounded-md border border-[#dfe1e6] p-3 dark:border-border">
            <div className="flex size-9 items-center justify-center rounded bg-[#0052cc] text-[10px] font-bold text-white">
              {DEMO_PAYROLL_BANK.bankLabel}
            </div>
            <div className="min-w-0 text-[13px]">
              <p className="truncate font-medium text-[#172b4d] dark:text-foreground">{DEMO_PAYROLL_BANK.accountName}</p>
              <p className="text-[#6b7785]">{DEMO_PAYROLL_BANK.bsbAccount}</p>
            </div>
          </div>
        ) : (
          <p className="mt-2 rounded-md border border-[#dfe1e6] p-3 text-[13px] text-[#6b7785] dark:border-border">
            No bank account is connected. This sandbox flow cannot send a live super payment.
          </p>
        )}
      </div>
      <fieldset className="mt-4">
        <legend className="text-[13px] font-semibold text-[#172b4d] dark:text-foreground">Authorisation code</legend>
        <p className="mt-1 text-[12px] text-[#6b7785]">Send a one-time code before Approve and pay.</p>
        <div className="mt-2 space-y-2">
          <label className="flex items-center gap-2 rounded-md border border-[#dfe1e6] p-2.5 text-[14px] dark:border-border">
            <input type="radio" name="authChannel" checked={channel === "sms"} onChange={() => setChannel("sms")} />
            SMS code
          </label>
          <label className="flex items-center gap-2 rounded-md border border-[#dfe1e6] p-2.5 text-[14px] dark:border-border">
            <input type="radio" name="authChannel" checked={channel === "email"} onChange={() => setChannel("email")} />
            Email code
          </label>
        </div>
      </fieldset>
      <button
        type="button"
        disabled={!canSubmit || pending || contributionCount === 0}
        onClick={() =>
          start(async () => {
            const res = await submitSuperForApproval(payRunId, channel);
            if (res.ok && res.data) {
              toast.success(`Demo ${channel.toUpperCase()} code: ${res.data.demoCode}`);
              router.push(`/employer/payroll/super/${payRunId}/submitted`);
              router.refresh();
            } else toast.error(res.ok ? "Missing response" : res.error);
          })
        }
        className="mt-5 flex h-10 w-full items-center justify-center rounded-md bg-[#0052cc] text-[14px] font-medium text-white hover:bg-[#0747a6] disabled:opacity-50 dark:bg-primary"
      >
        {pending ? "Submitting…" : "Submit for approval"}
      </button>
      {!canSubmit ? (
        <p className="mt-2 text-center text-[12px] text-[#de350b]">You need payroll approve access to submit.</p>
      ) : (
        <p className="mt-2 text-center text-[12px] text-[#6b7785]">Demo lodging only — no live fund payment.</p>
      )}
    </aside>
  );
}

export function SuperSubmittedCard({
  payRunId,
  maskedDestination,
  submissionDate,
  contributionCount,
  totalCents,
  channel = "sms",
}: {
  payRunId: string;
  maskedDestination: string;
  submissionDate: string;
  contributionCount: number;
  totalCents: number;
  channel?: "sms" | "email";
}) {
  return (
    <div className="mx-auto max-w-lg rounded-lg border border-[#dfe1e6] bg-white p-8 text-center shadow-sm dark:border-border dark:bg-surface">
      <div
        className="mx-auto mb-5 flex h-28 w-40 items-center justify-center rounded-md bg-gradient-to-br from-[#deebff] to-[#e3fcef]"
        aria-hidden
      >
        <span className="text-4xl">{channel === "email" ? "✉️" : "📱"}</span>
      </div>
      <h2 className="text-[20px] font-semibold text-[#172b4d] dark:text-foreground">Payment request submitted</h2>
      <p className="mt-3 text-[14px] leading-relaxed text-[#6b7785]">
        We&apos;ve sent {channel === "email" ? "an email" : "an SMS"} authorisation code to {maskedDestination}. Enter
        that code on the next screen to approve and send the payment.
      </p>
      <dl className="mt-6 space-y-2 text-left text-[14px]">
        <div className="flex justify-between gap-4">
          <dt className="text-[#6b7785]">Submission date</dt>
          <dd className="font-medium text-[#172b4d] dark:text-foreground">{submissionDate}</dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-[#6b7785]">
            {contributionCount} super payment{contributionCount === 1 ? "" : "s"}
          </dt>
          <dd className="font-medium tabular-nums text-[#172b4d] dark:text-foreground">{audPlain(totalCents)}</dd>
        </div>
      </dl>
      <div className="mt-8 flex flex-col gap-2 sm:flex-row sm:justify-center">
        <Link
          href="/employer/payroll/super"
          className="inline-flex h-10 items-center justify-center rounded-md border border-[#0052cc] px-4 text-[14px] font-medium text-[#0052cc] dark:border-primary dark:text-primary"
        >
          Back to super dashboard
        </Link>
        <Link
          href={`/employer/payroll/super/${payRunId}/approve`}
          className="inline-flex h-10 items-center justify-center rounded-md bg-[#0052cc] px-4 text-[14px] font-medium text-white hover:bg-[#0747a6] dark:bg-primary"
        >
          Continue to approve
        </Link>
      </div>
    </div>
  );
}

export function SuperApproveForm({
  payRunId,
  contributionCount,
  totalCents,
  submissionDate,
  approvalDate,
  authoriserName,
  authoriserEmail,
  authoriserInitials,
  maskedDestination,
  showDemoBank = true,
}: {
  payRunId: string;
  contributionCount: number;
  totalCents: number;
  submissionDate: string;
  approvalDate: string;
  authoriserName: string;
  authoriserEmail: string;
  authoriserInitials: string;
  maskedDestination: string;
  showDemoBank?: boolean;
}) {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [pending, start] = useTransition();

  return (
    <div className="mx-auto max-w-md rounded-lg border border-[#dfe1e6] bg-white p-6 shadow-sm dark:border-border dark:bg-surface">
      <h2 className="text-[18px] font-semibold text-[#172b4d] dark:text-foreground">Payment summary</h2>
      <dl className="mt-4 space-y-2 text-[14px]">
        <div className="flex justify-between gap-3">
          <dt className="text-[#6b7785]">
            {contributionCount} super contribution{contributionCount === 1 ? "" : "s"}
          </dt>
          <dd className="font-semibold tabular-nums text-[#172b4d] dark:text-foreground">{audPlain(totalCents)}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-[#6b7785]">Submission date</dt>
          <dd className="text-[#172b4d] dark:text-foreground">{submissionDate}</dd>
        </div>
        <div className="flex justify-between gap-3 border-b border-[#ebecf0] pb-3 dark:border-border">
          <dt className="text-[#6b7785]">Approval date</dt>
          <dd className="text-[#172b4d] dark:text-foreground">{approvalDate}</dd>
        </div>
      </dl>

      <p className="mt-5 text-[13px] font-semibold text-[#172b4d] dark:text-foreground">Pay from</p>
      {showDemoBank ? (
        <div className="mt-2 flex items-center gap-3 rounded-md border border-[#dfe1e6] p-3 dark:border-border">
          <Building2 className="size-5 text-[#0052cc]" aria-hidden />
          <div className="min-w-0 text-[13px]">
            <p className="font-medium text-[#172b4d] dark:text-foreground">{DEMO_PAYROLL_BANK.accountName}</p>
            <p className="text-[#6b7785]">{DEMO_PAYROLL_BANK.bsbAccount.replace(/\d(?=\d{4})/g, "*")}</p>
          </div>
        </div>
      ) : (
        <p className="mt-2 rounded-md border border-[#dfe1e6] p-3 text-[13px] text-[#6b7785] dark:border-border">
          No bank account is connected. This sandbox flow cannot send a live super payment.
        </p>
      )}
      {showDemoBank ? <p className="mt-1.5 text-[12px] text-[#6b7785]">Payments will be made from this account</p> : null}

      <p className="mt-5 text-[13px] font-semibold text-[#172b4d] dark:text-foreground">Authoriser</p>
      <div className="mt-2 flex items-center gap-3 rounded-md border border-[#dfe1e6] p-3 dark:border-border">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-[#ff8fab] text-[12px] font-semibold text-white">
          {authoriserInitials}
        </div>
        <div className="min-w-0 text-[13px]">
          <p className="font-medium text-[#172b4d] dark:text-foreground">{authoriserName}</p>
          <p className="truncate text-[#6b7785]">{authoriserEmail}</p>
          <p className="text-[#6b7785]">{maskedDestination}</p>
        </div>
      </div>

      <label className="mt-5 block text-[13px] font-semibold text-[#172b4d] dark:text-foreground">
        Enter authorisation code
        <input
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          placeholder="000000"
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
          className="mt-1.5 h-11 w-full rounded-md border border-[#dfe1e6] px-3 text-[16px] tracking-[0.3em] tabular-nums dark:border-border dark:bg-surface"
        />
      </label>
      <p className="mt-2 text-[13px] text-[#6b7785]">
        Didn&apos;t get the code?{" "}
        <button
          type="button"
          className="font-medium text-[#0052cc] hover:underline dark:text-primary"
          onClick={() =>
            start(async () => {
              const res = await resendSuperAuthCode(payRunId);
              if (res.ok && res.data) toast.success(`Demo code resent: ${res.data.demoCode}`);
              else toast.error(res.ok ? "Failed" : res.error);
            })
          }
        >
          Send code again
        </button>
      </p>

      <button
        type="button"
        disabled={code.length !== 6 || pending}
        onClick={() =>
          start(async () => {
            const res = await approveSuperPayment(payRunId, code);
            if (res.ok) {
              toast.success("Super payment approved (demo lodging).");
              router.push(`/employer/payroll/super/${payRunId}`);
              router.refresh();
            } else toast.error(res.error);
          })
        }
        className={cn(
          "mt-5 flex h-11 w-full items-center justify-center rounded-md text-[15px] font-medium text-white disabled:opacity-50",
          code.length === 6 ? "bg-[#0052cc] hover:bg-[#0747a6]" : "bg-[#6b7785]",
        )}
      >
        {pending ? "Approving…" : "Approve and lodge (demo)"}
      </button>
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const res = await rejectSuperPayment(payRunId);
            if (res.ok) {
              toast.message("Payment rejected.");
              router.push(`/employer/payroll/super/${payRunId}`);
              router.refresh();
            } else toast.error(res.error);
          })
        }
        className="mt-3 flex w-full items-center justify-center gap-1 text-[14px] font-medium text-[#de350b] hover:underline"
      >
        <X className="size-3.5" aria-hidden />
        Reject
      </button>
    </div>
  );
}
