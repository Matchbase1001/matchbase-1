import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { CalendarDays } from "lucide-react";
import { requireEmployer } from "@/server/auth/session";
import { dataMode } from "@/server/db/mode";
import { payrollWorkspace } from "@/server/payroll/live-workspace";
import {
  audPlain,
  batchStatus,
  fmtSuperDate,
  superBatchesFromPayRuns,
  superContributionsForRun,
} from "@/lib/payroll/super-batches";
import { PayrollMenuDropdown } from "@/components/payroll/payroll-chrome";
import { SuperStatusBadge, SuperSubmitPanel } from "@/components/payroll/super-payment-flow";

export const metadata: Metadata = { title: "Make payment · Superannuation" };

export default async function SuperMakePaymentPage({
  params,
}: {
  params: Promise<{ payRunId: string }>;
}) {
  const ctx = await requireEmployer("payroll:view");
  const { payRunId } = await params;
  const state = await payrollWorkspace(ctx.org, ctx.user);
  const run = (state.payRuns ?? []).find((r) => r.id === payRunId && r.orgId === ctx.org.id);
  if (!run || run.totals.superCents <= 0) notFound();

  const status = batchStatus(run);
  if (status === "Paid") redirect(`/employer/payroll/super/${payRunId}`);
  if (status === "Awaiting approval") redirect(`/employer/payroll/super/${payRunId}/submitted`);

  const employees = (state.employees ?? []).filter((e) => e.orgId === ctx.org.id);
  const profiles = (state.payrollProfiles ?? []).filter((p) => p.orgId === ctx.org.id);
  const [batch] = superBatchesFromPayRuns([run], (id) =>
    id ? state.users.find((u) => u.id === id)?.name : undefined,
  );
  if (!batch) notFound();
  const contributions = superContributionsForRun(run, employees, profiles);
  const today = fmtSuperDate(new Date().toISOString());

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
        <h1 className="text-[22px] font-semibold text-[#172b4d] dark:text-foreground">Make payment</h1>
      </div>

      <div className="grid gap-5 lg:grid-cols-[1fr_300px]">
        <div className="overflow-hidden rounded-lg border border-[#dfe1e6] bg-white shadow-sm dark:border-border dark:bg-surface">
          <div className="flex flex-wrap items-end justify-between gap-2 border-b border-[#dfe1e6] px-4 py-3 dark:border-border">
            <div>
              <h2 className="text-[15px] font-semibold text-[#172b4d] dark:text-foreground">Payment submission</h2>
              <p className="text-[13px] text-[#6b7785]">Select and submit super contributions.</p>
            </div>
            <p className="text-[13px] text-[#6b7785]">
              <span className="font-semibold tabular-nums text-[#172b4d] dark:text-foreground">{audPlain(batch.amountCents)}</span>{" "}
              Total selected amount
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-left text-[13px]">
              <thead>
                <tr className="border-b border-[#dfe1e6] bg-[#fafbfc] text-[#6b7785] dark:border-border dark:bg-surface-subtle">
                  <th className="w-10 px-3 py-3">
                    <input type="checkbox" defaultChecked className="size-4" aria-label="Select all" readOnly />
                  </th>
                  <th className="px-3 py-3 font-medium">Period</th>
                  <th className="px-3 py-3 font-medium">Payment date</th>
                  <th className="px-3 py-3 font-medium">Due</th>
                  <th className="px-3 py-3 font-medium">Employee</th>
                  <th className="px-3 py-3 font-medium">Type</th>
                  <th className="px-3 py-3 font-medium">Fund</th>
                  <th className="px-3 py-3 font-medium">Status</th>
                  <th className="px-3 py-3 text-right font-medium">Amount</th>
                </tr>
              </thead>
              <tbody>
                {contributions.map((c) => (
                  <tr key={c.employeeId} className="border-b border-[#ebecf0] last:border-0 dark:border-border">
                    <td className="px-3 py-3">
                      <input type="checkbox" defaultChecked className="size-4" aria-label={`Select ${c.employeeName}`} readOnly />
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap text-[#172b4d] dark:text-foreground">{c.periodLabel}</td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1 text-[#de350b]">
                        <CalendarDays className="size-3.5" aria-hidden />
                        {c.paymentDate}
                      </span>
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap text-[#172b4d] dark:text-foreground">{c.dueDate}</td>
                    <td className="px-3 py-3 font-medium text-[#172b4d] dark:text-foreground">{c.employeeName}</td>
                    <td className="px-3 py-3 text-[#172b4d] dark:text-foreground">{c.type}</td>
                    <td className="max-w-[180px] truncate px-3 py-3 text-[#172b4d] dark:text-foreground">{c.fund}</td>
                    <td className="px-3 py-3">
                      <SuperStatusBadge status={c.status} />
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums text-[#172b4d] dark:text-foreground">
                      {audPlain(c.amountCents)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <SuperSubmitPanel
          payRunId={payRunId}
          contributionCount={contributions.length}
          totalCents={batch.amountCents}
          submissionDate={today}
          canSubmit={ctx.can("payroll:approve")}
          showDemoBank={dataMode() !== "supabase"}
        />
      </div>
    </>
  );
}
