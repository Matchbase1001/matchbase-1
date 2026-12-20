import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Info } from "lucide-react";
import { requireEmployer } from "@/server/auth/session";
import { payrollWorkspace } from "@/server/payroll/live-workspace";
import {
  audPlain,
  batchStatus,
  fmtSuperDate,
  superBatchesFromPayRuns,
  superContributionsForRun,
} from "@/lib/payroll/super-batches";
import { PayrollMenuDropdown, XeroPrimaryButton } from "@/components/payroll/payroll-chrome";
import { SuperStatusBadge } from "@/components/payroll/super-payment-flow";

export const metadata: Metadata = { title: "Payment batch details · Payroll" };

export default async function SuperBatchDetailPage({
  params,
}: {
  params: Promise<{ payRunId: string }>;
}) {
  const ctx = await requireEmployer("payroll:view");
  const { payRunId } = await params;
  const state = await payrollWorkspace(ctx.org, ctx.user);
  const run = (state.payRuns ?? []).find((r) => r.id === payRunId && r.orgId === ctx.org.id);
  if (!run || run.totals.superCents <= 0) notFound();

  const employees = (state.employees ?? []).filter((e) => e.orgId === ctx.org.id);
  const profiles = (state.payrollProfiles ?? []).filter((p) => p.orgId === ctx.org.id);
  const [batch] = superBatchesFromPayRuns([run], (id) =>
    id ? state.users.find((u) => u.id === id)?.name : undefined,
  );
  if (!batch) notFound();

  const contributions = superContributionsForRun(run, employees, profiles);
  const status = batchStatus(run);
  const paidLabel =
    status === "Paid"
      ? "Lodged in demo (not a live fund payment)"
      : status === "Awaiting approval"
        ? "Awaiting authorisation"
        : status === "Unpaid"
          ? "Unlodged (demo)"
          : "Draft batch";

  return (
    <>
      <div className="-mx-4 mb-5 border-b border-[#dfe1e6] bg-[#f4f5f7] px-4 py-4 sm:-mx-6 sm:px-6 dark:border-border dark:bg-surface-subtle">
        <div className="mb-3">
          <PayrollMenuDropdown />
        </div>
        <Link
          href="/employer/payroll/super"
          className="mb-2 inline-block text-[13px] font-medium text-[#0052cc] hover:underline dark:text-primary"
        >
          Automatic superannuation
        </Link>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h1 className="text-[22px] leading-tight font-semibold text-[#172b4d] dark:text-foreground">
            Payment batch details
          </h1>
          {status === "Unpaid" ? (
            <XeroPrimaryButton href={`/employer/payroll/super/${payRunId}/pay`}>Submit for approval</XeroPrimaryButton>
          ) : null}
          {status === "Awaiting approval" ? (
            <XeroPrimaryButton href={`/employer/payroll/super/${payRunId}/approve`}>Continue to approve</XeroPrimaryButton>
          ) : null}
        </div>
      </div>

      <div className="overflow-hidden rounded-lg border border-[#dfe1e6] bg-white shadow-sm dark:border-border dark:bg-surface">
        <div className="border-b border-[#dfe1e6] px-5 py-5 dark:border-border">
          <p className="text-[15px] font-semibold text-[#172b4d] dark:text-foreground">{paidLabel}</p>
          <div className="mt-2 flex flex-wrap items-center gap-2.5">
            <p className="text-[28px] font-semibold tracking-tight tabular-nums text-[#172b4d] dark:text-foreground">
              {audPlain(batch.amountCents)}
            </p>
            <SuperStatusBadge status={status} />
          </div>
          <dl className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <div>
              <dt className="text-[12px] text-[#6b7785]">Submission date</dt>
              <dd className="mt-1 text-[14px] text-[#172b4d] dark:text-foreground">{batch.submissionDate}</dd>
            </div>
            <div>
              <dt className="text-[12px] text-[#6b7785]">Due</dt>
              <dd className="mt-1 text-[14px] text-[#172b4d] dark:text-foreground">{batch.dueDate}</dd>
            </div>
            <div>
              <dt className="text-[12px] text-[#6b7785]">Approved date</dt>
              <dd className="mt-1 text-[14px] text-[#172b4d] dark:text-foreground">{batch.approvedDate ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-[12px] text-[#6b7785]">Approved by</dt>
              <dd className="mt-1 text-[14px] text-[#172b4d] dark:text-foreground">{batch.approvedBy ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-[12px] text-[#6b7785]">
                <span className="inline-flex items-center gap-1">
                  Lodged date (demo)
                  <Info className="size-3.5 text-[#6b7785]" aria-hidden />
                </span>
              </dt>
              <dd className="mt-1 text-[14px] text-[#172b4d] dark:text-foreground">{batch.paidDate ?? "—"}</dd>
            </div>
          </dl>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] text-left text-[13px]">
            <thead>
              <tr className="border-b border-[#dfe1e6] bg-[#fafbfc] text-[#6b7785] dark:border-border dark:bg-surface-subtle">
                <th className="px-4 py-3 font-medium">Period</th>
                <th className="px-3 py-3 font-medium">Payment date</th>
                <th className="px-3 py-3 font-medium">Due</th>
                <th className="px-3 py-3 font-medium">Employee</th>
                <th className="px-3 py-3 font-medium">Type</th>
                <th className="px-3 py-3 font-medium">Fund</th>
                <th className="px-3 py-3 font-medium">Status</th>
                <th className="px-4 py-3 text-right font-medium">Amount</th>
              </tr>
            </thead>
            <tbody>
              {contributions.map((c) => (
                <tr key={c.employeeId} className="border-b border-[#ebecf0] last:border-0 dark:border-border">
                  <td className="px-4 py-3 whitespace-nowrap text-[#172b4d] dark:text-foreground">{c.periodLabel}</td>
                  <td className="px-3 py-3 whitespace-nowrap text-[#172b4d] dark:text-foreground">{c.paymentDate}</td>
                  <td className="px-3 py-3 whitespace-nowrap text-[#172b4d] dark:text-foreground">{c.dueDate}</td>
                  <td className="px-3 py-3 font-medium text-[#172b4d] dark:text-foreground">{c.employeeName}</td>
                  <td className="px-3 py-3 text-[#172b4d] dark:text-foreground">{c.type}</td>
                  <td className="max-w-[220px] truncate px-3 py-3 text-[#172b4d] dark:text-foreground">{c.fund}</td>
                  <td className="px-3 py-3">
                    <SuperStatusBadge status={c.status} />
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums text-[#172b4d] dark:text-foreground">
                    {audPlain(c.amountCents)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex flex-col items-end gap-2 border-t border-[#dfe1e6] px-5 py-4 dark:border-border">
          <div className="flex w-full max-w-xs items-baseline justify-between gap-6 text-[13px] text-[#172b4d] dark:text-foreground">
            <span>
              {contributions.length} employee{contributions.length === 1 ? "" : "s"}&apos; contributions
            </span>
            <span className="tabular-nums">${audPlain(batch.amountCents)}</span>
          </div>
          <div className="flex w-full max-w-xs items-baseline justify-between gap-6 border-y border-[#172b4d] py-1.5 text-[14px] font-semibold text-[#172b4d] dark:border-foreground dark:text-foreground">
            <span>Total</span>
            <span className="tabular-nums">${audPlain(batch.amountCents)}</span>
          </div>
        </div>
      </div>

      <p className="mt-3 text-[12px] text-[#6b7785]">
        Period {fmtSuperDate(run.periodStartsAt)} – {fmtSuperDate(run.periodEndsAt)} · Pay run {run.id}
      </p>
    </>
  );
}
