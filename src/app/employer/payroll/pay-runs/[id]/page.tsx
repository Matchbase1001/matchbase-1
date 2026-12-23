import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireEmployer } from "@/server/auth/session";
import { payrollWorkspace } from "@/server/payroll/live-workspace";
import { PayrollActions } from "@/components/workforce/actions";
import { aud, formatHours, payRunStatusLabel } from "@/lib/payroll/display";
import { Badge } from "@/components/ui/badge";
import { XeroPageHeader, XeroPanel, XeroStatusPill } from "@/components/payroll/payroll-chrome";

export const metadata: Metadata = { title: "Pay run · Payroll" };

function fmtDate(iso: string) {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00`);
  return d.toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" });
}

export default async function PayRunDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireEmployer("payroll:view");
  const { id } = await params;
  const state = await payrollWorkspace(ctx.org, ctx.user);
  const run = (state.payRuns ?? []).find((p) => p.id === id && p.orgId === ctx.org.id);
  if (!run) notFound();
  const { loadManageWorkspace } = await import("@/server/queries/manage-workspace");
  const { payRunInPayrollScope } = await import("@/lib/workforce/manage-workspace");
  const manage = await loadManageWorkspace(ctx.org);
  if (!payRunInPayrollScope(run, state.employees ?? [], manage.payrollScope, manage.workplace?.id)) notFound();

  const employees = state.employees ?? [];
  const nameOf = (employeeId: string) => employees.find((e) => e.id === employeeId)?.fullName ?? "Employee";
  const classificationOf = (employeeId: string) =>
    (state.payrollProfiles ?? []).find((p) => p.employeeId === employeeId && p.orgId === ctx.org.id)?.classification;
  const payment = (state.paymentSubmissions ?? []).find((p) => p.payRunId === run.id && p.orgId === ctx.org.id);
  const payslips = (state.payslips ?? []).filter((p) => p.payRunId === run.id && p.orgId === ctx.org.id);
  const open = run.status !== "finalised" && run.status !== "cancelled" && run.status !== "reversed";

  return (
    <>
      <XeroPageHeader
        title="Pay run"
        actions={
          <Link href="/employer/payroll/pay-runs" className="text-[14px] font-medium text-[#0052cc] hover:underline dark:text-primary">
            All pay runs
          </Link>
        }
      />

      <XeroPanel className="mb-4">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#ebecf0] px-5 py-4 dark:border-border">
          <div>
            <p className="text-[13px] text-[#6b7785]">
              {fmtDate(run.periodStartsAt)} – {fmtDate(run.periodEndsAt)}
            </p>
            <h2 className="mt-1 text-[20px] font-semibold text-[#172b4d] dark:text-foreground">
              Payday {fmtDate(run.payDate)}
            </h2>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <XeroStatusPill>{payRunStatusLabel(run.status)}</XeroStatusPill>
              {run.synthetic ? <Badge tone="outline">Synthetic calculation</Badge> : null}
              {payment ? <Badge tone="outline">Sandbox payment: {payment.status}</Badge> : null}
              {run.status === "finalised" && !payment ? <Badge tone="outline">Not paid</Badge> : null}
            </div>
          </div>
          <p className="max-w-md text-[13px] leading-relaxed text-[#42526e] dark:text-muted-foreground">
            {open
              ? "Check each person, then finalise. Super on each payslip is included with that wage for the employee's fund and membership. Finalising issues payslips. It does not send the wage or the super to a bank or fund."
              : run.status === "finalised"
                ? "Payslips are issued, including the super amount beside the wage. No money has been sent to the bank or the super fund."
                : "This run is closed. Reserved hours were released when it was cancelled."}
          </p>
        </div>
        <div className="grid grid-cols-2 divide-x divide-[#dfe1e6] sm:grid-cols-4 dark:divide-border">
          {[
            ["Earnings", run.totals.grossCents],
            ["Tax", run.totals.taxCents],
            ["Super", run.totals.superCents],
            ["Net pay", run.totals.netCents],
          ].map(([label, cents]) => (
            <div key={label} className="px-5 py-4">
              <p className="text-[13px] text-[#6b7785]">{label}</p>
              <p className="mt-1 text-[22px] leading-none font-semibold text-[#172b4d] tabular-nums dark:text-foreground">
                {aud(Number(cents))}
              </p>
            </div>
          ))}
        </div>
      </XeroPanel>

      <XeroPanel className="mb-4">
        <div className="border-b border-[#ebecf0] px-5 py-3 dark:border-border">
          <h2 className="text-[15px] font-semibold text-[#172b4d] dark:text-foreground">Payslips</h2>
          <p className="mt-0.5 text-[13px] text-[#6b7785]">
            {run.linesByEmployee.length} {run.linesByEmployee.length === 1 ? "person" : "people"}
            {run.inputSnapshot.length ? ` · ${run.inputSnapshot.length} timesheet${run.inputSnapshot.length === 1 ? "" : "s"}` : ""}
            {payslips.length ? ` · ${payslips.length} payslip${payslips.length === 1 ? "" : "s"} issued` : ""}
          </p>
        </div>
        <ul className="divide-y divide-[#ebecf0] dark:divide-border">
          {run.linesByEmployee.map((line) => {
            const minutes = line.lines.reduce((sum, item) => sum + (item.minutes ?? 0), 0);
            const lineCount = line.lines.length;
            return (
              <li key={line.employeeId}>
                <details className="group">
                  <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-3 px-5 py-4 hover:bg-[#fafbfc] dark:hover:bg-surface-subtle">
                    <div className="min-w-0">
                      <Link
                        href={`/employer/payroll/employees/${line.employeeId}`}
                        className="text-[15px] font-semibold text-[#172b4d] hover:text-[#0052cc] dark:text-foreground dark:hover:text-primary"
                      >
                        {nameOf(line.employeeId)}
                      </Link>
                      <p className="text-[13px] text-[#6b7785]">
                        {minutes > 0 ? formatHours(minutes / 60) : "No timesheet hours"}
                        {classificationOf(line.employeeId) ? ` · ${classificationOf(line.employeeId)}` : ""}
                        {lineCount ? ` · ${lineCount} line${lineCount === 1 ? "" : "s"}` : ""}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-4 text-[14px] tabular-nums">
                      <span className="text-[#6b7785]">{aud(line.grossCents)}</span>
                      <span className="text-[#6b7785]">{aud(line.taxCents)} tax</span>
                      <span className="text-[#6b7785]">{aud(line.superCents)} super</span>
                      <span className="font-semibold text-[#172b4d] dark:text-foreground">{aud(line.netCents)}</span>
                      <span className="text-[12px] font-medium text-[#0052cc] group-open:hidden">Show</span>
                      <span className="hidden text-[12px] font-medium text-[#0052cc] group-open:inline">Hide</span>
                    </div>
                  </summary>
                  <div className="overflow-x-auto border-t border-[#ebecf0] bg-[#fafbfc] px-5 py-3 dark:border-border dark:bg-surface-subtle">
                    <table className="w-full min-w-[520px] text-left text-[13px]">
                      <thead>
                        <tr className="text-[#6b7785]">
                          <th className="py-1 font-medium">Pay item</th>
                          <th className="py-1 font-medium">Type</th>
                          <th className="py-1 text-right font-medium">Hours</th>
                          <th className="py-1 text-right font-medium">Amount</th>
                        </tr>
                      </thead>
                      <tbody>
                        {line.lines.map((item, index) => (
                          <tr key={`${item.code}-${index}`} className="border-t border-[#ebecf0] dark:border-border">
                            <td className="py-1.5 text-[#172b4d] dark:text-foreground">{item.label}</td>
                            <td className="py-1.5 capitalize text-[#6b7785]">{item.kind}</td>
                            <td className="py-1.5 text-right tabular-nums">{item.minutes ? formatHours(item.minutes / 60) : "—"}</td>
                            <td className="py-1.5 text-right tabular-nums">{aud(item.amountCents)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              </li>
            );
          })}
        </ul>
      </XeroPanel>

      <XeroPanel className="p-5">
        <h2 className="mb-1 text-[15px] font-semibold text-[#172b4d] dark:text-foreground">
          {run.status === "finalised" ? "After finalise" : "Finish this run"}
        </h2>
        <p className="mb-3 text-[13px] leading-relaxed text-[#6b7785]">
          Bank file (ABA) download stays blocked until a bank has accepted the file and the figures are independently verified. Preparing this run never pays wages.
        </p>
        <PayrollActions payRunId={run.id} status={run.status} paymentStatus={payment?.status} />
        {run.status === "finalised" ? (
          <div className="mt-4 flex flex-wrap gap-4 text-[14px]">
            <Link href={`/employer/payroll/super/${run.id}`} className="font-medium text-[#0052cc] hover:underline dark:text-primary">
              Super for this run
            </Link>
            <Link href="/employer/payroll/stp" className="font-medium text-[#0052cc] hover:underline dark:text-primary">
              STP status
            </Link>
          </div>
        ) : null}
      </XeroPanel>
    </>
  );
}
