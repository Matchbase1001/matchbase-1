import type { Metadata } from "next";
import Link from "next/link";
import { AlertCircle, ChevronRight, X } from "lucide-react";
import { requireEmployer } from "@/server/auth/session";
import { dataMode } from "@/server/db/mode";
import { commit } from "@/server/demo/store";
import { seedDemoSuperBatches } from "@/server/demo/workforce-backfill";
import { payrollWorkspace } from "@/server/payroll/live-workspace";
import { audPlain, superBatchesFromPayRuns } from "@/lib/payroll/super-batches";
import {
  XeroPageHeader,
  XeroPanel,
  XeroPrimaryButton,
} from "@/components/payroll/payroll-chrome";
import { SuperStatusBadge } from "@/components/payroll/super-payment-flow";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Automatic superannuation · Payroll" };

export default async function PayrollSuperPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string }>;
}) {
  const ctx = await requireEmployer("payroll:view");
  const { view } = await searchParams;
  const paidOnly = view === "paid";
  const unpaidOnly = view === "unpaid";

  const state = await payrollWorkspace(ctx.org, ctx.user);
  if (dataMode() === "demo" && seedDemoSuperBatches(state)) commit();
  const runs = (state.payRuns ?? []).filter((r) => r.orgId === ctx.org.id);
  const batches = superBatchesFromPayRuns(runs, (id) =>
    id ? state.users.find((u) => u.id === id)?.name : undefined,
  );

  const unpaidBatches = batches.filter((b) => b.status === "Unpaid" || b.status === "Awaiting approval");
  const actionUnpaid = batches.filter((b) => b.status === "Unpaid");
  const paidBatches = batches.filter((b) => b.status === "Paid");
  const primaryUnpaidId = actionUnpaid[0]?.id ?? unpaidBatches[0]?.id;

  const visible = unpaidOnly
    ? unpaidBatches
    : paidOnly
      ? paidBatches
      : batches.filter((b) => b.status === "Paid" || b.status === "Unpaid" || b.status === "Awaiting approval");

  return (
    <>
      <XeroPageHeader
        title="Automatic superannuation"
        actions={
          <XeroPrimaryButton
            href={primaryUnpaidId ? `/employer/payroll/super/${primaryUnpaidId}/pay` : "/employer/payroll/pay-runs"}
          >
            Add super payment
          </XeroPrimaryButton>
        }
      />

      <XeroPanel className="relative mb-6 p-0">
        <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
          <div
            className="flex h-[120px] w-full shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-[#e6fcff] via-[#deebff] to-[#e3fcef] sm:w-[200px]"
            aria-hidden
          >
            <div className="flex items-end gap-1.5">
              {[0, 1, 2].map((i) => (
                <div key={i} className="flex flex-col items-center gap-1">
                  <div className="size-7 rounded-full bg-[#b3d4ff] ring-2 ring-white" />
                  <div className="h-2 w-6 rounded-sm bg-[#ffc400]" />
                </div>
              ))}
            </div>
          </div>
          <div className="min-w-0 flex-1 pr-8">
            <p className="text-[17px] font-semibold text-[#172b4d] dark:text-foreground">
              Pay superannuation — accurate, compliant, effortless
            </p>
            <p className="mt-2 max-w-2xl text-[14px] leading-relaxed text-[#6b7785]">
              Past recordings come from finalised pay runs. Unpaid contributions are super amounts on
              calculated or approved runs that have not been posted yet. Live fund lodging is not
              configured in this demo.
            </p>
            <Link
              href="/employer/payroll/settings"
              className="mt-2 inline-block text-[14px] font-medium text-[#0052cc] hover:underline dark:text-primary"
            >
              Learn more about Automatic Superannuation
            </Link>
          </div>
          <Link
            href="/employer/payroll/super"
            className="absolute top-3 right-3 inline-flex items-center gap-1 rounded px-2 py-1 text-[13px] text-[#6b7785] hover:bg-[#f4f5f7] dark:hover:bg-neutral-bg"
            aria-label="Dismiss banner"
          >
            Close
            <X className="size-3.5" aria-hidden />
          </Link>
        </div>
      </XeroPanel>

      {actionUnpaid.length > 0 ? (
        <section className="mb-6">
          <h2 className="mb-3 text-[15px] font-semibold text-[#172b4d] dark:text-foreground">Action required</h2>
          <div className="space-y-3">
            {actionUnpaid.map((b) => (
              <Link
                key={b.id}
                href={`/employer/payroll/super/${b.id}`}
                className="flex items-center gap-4 rounded-lg border border-[#dfe1e6] bg-white p-4 shadow-sm transition-colors hover:border-[#4c9aff] dark:border-border dark:bg-surface"
              >
                <div className="min-w-0 flex-1">
                  <SuperStatusBadge status="Unpaid" />
                  <p className="mt-2 text-[15px] font-semibold text-[#172b4d] dark:text-foreground">
                    {b.contributionCount} unpaid contribution{b.contributionCount === 1 ? "" : "s"} · due {b.dueDate}
                  </p>
                  <p className="mt-1 text-[22px] font-semibold tabular-nums tracking-tight text-[#172b4d] dark:text-foreground">
                    {audPlain(b.amountCents)}
                  </p>
                  <p className="mt-2 flex items-center gap-1.5 text-[13px] text-[#de350b] dark:text-danger-fg">
                    <AlertCircle className="size-3.5 shrink-0" aria-hidden />
                    Submit for approval to send this super payment
                  </p>
                </div>
                <ChevronRight className="size-5 shrink-0 text-[#6b7785]" aria-hidden />
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      <XeroPanel>
        <div className="flex flex-wrap items-end gap-5 border-b border-[#dfe1e6] px-4 pt-1 dark:border-border">
          <Link
            href="/employer/payroll/super"
            aria-current={!paidOnly && !unpaidOnly ? "page" : undefined}
            className={cn(
              "-mb-px border-b-[3px] pb-2.5 text-[14px] font-medium",
              !paidOnly && !unpaidOnly
                ? "border-[#0052cc] text-[#0052cc] dark:border-primary dark:text-primary"
                : "border-transparent text-[#6b7785] hover:text-[#172b4d]",
            )}
          >
            All payment batches
          </Link>
          <Link
            href="/employer/payroll/super?view=paid"
            aria-current={paidOnly ? "page" : undefined}
            className={cn(
              "-mb-px border-b-[3px] pb-2.5 text-[14px] font-medium",
              paidOnly
                ? "border-[#0052cc] text-[#0052cc] dark:border-primary dark:text-primary"
                : "border-transparent text-[#6b7785] hover:text-[#172b4d]",
            )}
          >
            Lodged demo ({paidBatches.length})
          </Link>
        </div>

        {!visible.length ? (
          <p className="px-4 py-12 text-center text-[15px] text-[#6b7785]">
            {unpaidOnly
              ? "No unpaid contributions. Finalise pay runs with super to create payment batches."
              : "No past superannuation recordings yet. Finalise a pay run to create a payment batch."}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-[14px]">
              <thead>
                <tr className="border-b border-[#dfe1e6] text-[#6b7785] dark:border-border">
                  <th className="px-4 py-3 font-medium">
                    Submission date
                    <span className="ml-1 text-[11px]" aria-hidden>
                      ↓
                    </span>
                  </th>
                  <th className="px-3 py-3 font-medium">Status</th>
                  <th className="px-3 py-3 text-right font-medium">Amount</th>
                  <th className="px-3 py-3 font-medium">Approved</th>
                  <th className="px-4 py-3 font-medium">Last updated</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((b) => (
                  <tr
                    key={b.id}
                    className="border-b border-[#ebecf0] last:border-0 hover:bg-[#fafbfc] dark:border-border dark:hover:bg-neutral-bg/40"
                  >
                    <td className="px-4 py-3.5">
                      <Link
                        href={`/employer/payroll/super/${b.id}`}
                        className="font-semibold text-[#172b4d] hover:text-[#0052cc] hover:underline dark:text-foreground dark:hover:text-primary"
                      >
                        {b.submissionDate}
                      </Link>
                    </td>
                    <td className="px-3 py-3.5">
                      <SuperStatusBadge status={b.status} />
                    </td>
                    <td className="px-3 py-3.5 text-right tabular-nums text-[#172b4d] dark:text-foreground">
                      {audPlain(b.amountCents)}
                    </td>
                    <td className="px-3 py-3.5 text-[#172b4d] dark:text-foreground">{b.approvedDate ?? "—"}</td>
                    <td className="px-4 py-3.5 text-[#172b4d] dark:text-foreground">{b.lastUpdated}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </XeroPanel>
    </>
  );
}
