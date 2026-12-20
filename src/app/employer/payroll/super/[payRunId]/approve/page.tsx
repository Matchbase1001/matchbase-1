import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireEmployer } from "@/server/auth/session";
import { dataMode } from "@/server/db/mode";
import { payrollWorkspace } from "@/server/payroll/live-workspace";
import { batchStatus, fmtSuperDate, maskEmail, superBatchesFromPayRuns } from "@/lib/payroll/super-batches";
import { PayrollMenuDropdown } from "@/components/payroll/payroll-chrome";
import { SuperApproveForm } from "@/components/payroll/super-payment-flow";

export const metadata: Metadata = { title: "Approve super payment · Superannuation" };

export default async function SuperApprovePage({
  params,
}: {
  params: Promise<{ payRunId: string }>;
}) {
  const ctx = await requireEmployer("payroll:approve");
  const { payRunId } = await params;
  const state = await payrollWorkspace(ctx.org, ctx.user);
  const run = (state.payRuns ?? []).find((r) => r.id === payRunId && r.orgId === ctx.org.id);
  if (!run || run.totals.superCents <= 0) notFound();

  const status = batchStatus(run);
  if (status === "Paid") redirect(`/employer/payroll/super/${payRunId}`);
  if (status !== "Awaiting approval") redirect(`/employer/payroll/super/${payRunId}/pay`);

  const [batch] = superBatchesFromPayRuns([run], (id) =>
    id ? state.users.find((u) => u.id === id)?.name : undefined,
  );
  if (!batch) notFound();

  const initials = ctx.user.name
    .split(/\s+/)
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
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
        <h1 className="text-[22px] font-semibold text-[#172b4d] dark:text-foreground">Approve payment</h1>
      </div>

      <SuperApproveForm
        payRunId={payRunId}
        contributionCount={batch.contributionCount}
        totalCents={batch.amountCents}
        submissionDate={fmtSuperDate(run.superPayment?.submittedAt ?? run.createdAt)}
        approvalDate={today}
        authoriserName={ctx.user.name}
        authoriserEmail={maskEmail(ctx.user.email)}
        authoriserInitials={initials}
        maskedDestination={run.superPayment?.maskedDestination ?? "******"}
        showDemoBank={dataMode() !== "supabase"}
      />
    </>
  );
}
