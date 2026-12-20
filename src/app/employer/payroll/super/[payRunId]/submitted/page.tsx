import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireEmployer } from "@/server/auth/session";
import { payrollWorkspace } from "@/server/payroll/live-workspace";
import { batchStatus, fmtSuperDate, superBatchesFromPayRuns } from "@/lib/payroll/super-batches";
import { PayrollMenuDropdown } from "@/components/payroll/payroll-chrome";
import { SuperSubmittedCard } from "@/components/payroll/super-payment-flow";

export const metadata: Metadata = { title: "Payment request submitted · Superannuation" };

export default async function SuperSubmittedPage({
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
  if (status === "Unpaid") redirect(`/employer/payroll/super/${payRunId}/pay`);

  const [batch] = superBatchesFromPayRuns([run], (id) =>
    id ? state.users.find((u) => u.id === id)?.name : undefined,
  );
  if (!batch) notFound();

  const masked = run.superPayment?.maskedDestination ?? "******";
  const submissionDate = fmtSuperDate(run.superPayment?.submittedAt ?? new Date().toISOString());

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

      <SuperSubmittedCard
        payRunId={payRunId}
        maskedDestination={masked}
        submissionDate={submissionDate}
        contributionCount={batch.contributionCount}
        totalCents={batch.amountCents}
        channel={run.superPayment?.channel === "email" ? "email" : "sms"}
      />
      <p className="mx-auto mt-4 max-w-lg text-center text-[12px] text-[#6b7785]">
        Demo only — no SMS provider is connected. Use the code shown in the toast when you submitted, or tap Send code
        again on the next screen.
      </p>
    </>
  );
}
