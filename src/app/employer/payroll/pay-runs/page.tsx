import type { Metadata } from "next";
import Link from "next/link";
import { requireEmployer } from "@/server/auth/session";
import { db } from "@/server/demo/store";
import { wf } from "@/server/services/workforce";
import { PayrollActions } from "@/components/workforce/actions";
import { aud, PAYROLL_WORKFLOW_STEPS, payFrequencyLabel, payRunStatusLabel, timesheetFilter } from "@/lib/payroll/display";
import { getActivePayrollProvider, payrollConnectionSummary } from "@/lib/payroll/provider";
import { selectablePayRunPacks } from "@/lib/payroll/rule-packs/registry";
import { Badge } from "@/components/ui/badge";
import {
  XeroFilterPill,
  XeroPageHeader,
  XeroPanel,
  XeroPrimaryButton,
  XeroStatusPill,
} from "@/components/payroll/payroll-chrome";

export const metadata: Metadata = { title: "Pay employees · Payroll" };

function fmtDate(iso: string) {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00`);
  return d.toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" });
}

export default async function PayEmployeesPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; payRunId?: string }>;
}) {
  const ctx = await requireEmployer("payroll:view");
  const { view, payRunId: focusPayRunId } = await searchParams;
  const draftOnly = view === "draft";
  const state = wf(db());
  const schedules = (state.paySchedules ?? []).filter((s) => s.orgId === ctx.org.id);
  const scheduleOpts = schedules.map((s) => ({ id: s.id, label: `${s.label} (${s.frequency})` }));
  const timesheets = (state.timesheets ?? []).filter((t) => t.orgId === ctx.org.id);
  const pendingTs = timesheets.filter((t) => timesheetFilter(t) === "pending").length;
  const runs = (state.payRuns ?? [])
    .filter((p) => p.orgId === ctx.org.id)
    .filter((p) => (draftOnly ? p.status !== "finalised" && p.status !== "cancelled" : true) || p.id === focusPayRunId)
    .sort((a, b) => {
      if (focusPayRunId) {
        const af = a.id === focusPayRunId ? 0 : 1;
        const bf = b.id === focusPayRunId ? 0 : 1;
        if (af !== bf) return af - bf;
      }
      return b.payDate.localeCompare(a.payDate);
    });
  const needsRecalc = runs.filter((r) => r.status === "needs_recalculation").length;
  const connection = payrollConnectionSummary(getActivePayrollProvider());
  const rulePacks = selectablePayRunPacks().map((p) => ({ id: p.id, label: `${p.label} [${p.status}]` }));
  const payments = (state.paymentSubmissions ?? []).filter((p) => p.orgId === ctx.org.id);
  const paymentByRun = new Map(payments.map((p) => [p.payRunId, p]));

  return (
    <>
      <XeroPageHeader
        title="Pay employees"
        actions={<XeroPrimaryButton href="#new-pay-run">New pay run</XeroPrimaryButton>}
      />

      <p className="mb-3 text-[13px] text-[#6b7785]">
        Workflow: {PAYROLL_WORKFLOW_STEPS.join(" → ")}. Finalise ≠ paid — payment, STP, and super are separate statuses.
      </p>

      {(pendingTs > 0 || needsRecalc > 0) && (
        <div className="mb-4 rounded-lg border border-[#ff8b00]/45 bg-[#FFFAE6] px-4 py-3 text-[14px] text-[#172b4d] dark:border-warning-fg/40 dark:bg-warning-bg/40 dark:text-foreground">
          <p className="font-semibold">Exceptions</p>
          <p className="mt-1 text-[#6b7785] dark:text-muted-foreground">
            {needsRecalc > 0 ? (
              <>
                {needsRecalc} pay run{needsRecalc === 1 ? "" : "s"} need recalculation before review/finalise.{" "}
              </>
            ) : null}
            {pendingTs > 0 ? (
              <>
                {pendingTs} timesheet{pendingTs === 1 ? "" : "s"} still pending approval.{" "}
                <Link href="/employer/payroll/timesheets?status=pending" className="font-medium text-[#0052cc] hover:underline dark:text-primary">
                  Review hours
                </Link>
              </>
            ) : null}
          </p>
        </div>
      )}

      <div className="mb-4 rounded-lg border border-[#dfe1e6] bg-white px-4 py-3 text-[13px] text-[#42526e] shadow-sm dark:border-border dark:bg-surface dark:text-muted-foreground">
        <span className="font-semibold text-[#172b4d] dark:text-foreground">{connection.headline}</span>
        {" · "}
        STP {connection.supportsStp ? "available" : "blocked"} · bank payment{" "}
        {connection.supportsLiveAbaPayment ? "available" : "blocked in demo"}
      </div>

      <div className="mb-3 rounded-lg border border-[#ff5630]/40 bg-white p-4 shadow-sm dark:border-danger-fg/40 dark:bg-surface">
        <div className="flex gap-3">
          <span className="mt-0.5 w-1 shrink-0 rounded-full bg-[#ff5630]" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-semibold text-[#172b4d] dark:text-foreground">STP reporting is separate from finalise</p>
            <p className="mt-1 text-[14px] text-[#6b7785]">ATO lodging stays blocked while the demo provider is active. Finalising a run never lodges STP.</p>
            <div className="mt-3 flex justify-end">
              <Link href="/employer/payroll/stp" className="text-[14px] font-medium text-[#0052cc] hover:underline dark:text-primary">
                View STP status
              </Link>
            </div>
          </div>
        </div>
      </div>

      <div id="new-pay-run" className="mb-5 scroll-mt-24">
        <XeroPanel className="p-5">
          <h2 className="mb-1 text-[15px] font-semibold text-[#172b4d] dark:text-foreground">1. Choose period</h2>
          <p className="mb-3 text-[13px] text-[#6b7785]">Select a pay frequency, then calculate. Review exceptions before finalise.</p>
          <PayrollActions schedules={scheduleOpts} rulePacks={rulePacks} />
        </XeroPanel>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <XeroFilterPill href="/employer/payroll/pay-runs" active={!draftOnly}>
          All pay runs
        </XeroFilterPill>
        <XeroFilterPill href="/employer/payroll/pay-runs?view=draft" active={draftOnly}>
          Draft / open
        </XeroFilterPill>
      </div>

      <XeroPanel>
        {!runs.length ? (
          <p className="px-4 py-10 text-center text-[15px] text-[#6b7785]">No pay runs yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-left text-[14px]">
              <thead>
                <tr className="border-b border-[#dfe1e6] text-[#6b7785] dark:border-border">
                  <th className="px-4 py-3 font-medium">Frequency</th>
                  <th className="px-3 py-3 font-medium">Period</th>
                  <th className="px-3 py-3 font-medium">Payment date</th>
                  <th className="px-3 py-3 text-right font-medium">Wages</th>
                  <th className="px-3 py-3 text-right font-medium">Tax</th>
                  <th className="px-3 py-3 text-right font-medium">Super</th>
                  <th className="px-3 py-3 text-right font-medium">Net pay</th>
                  <th className="px-3 py-3 font-medium">Status</th>
                  <th className="px-3 py-3 font-medium">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {runs.map((r) => {
                  const schedule = schedules.find((s) => s.id === r.payScheduleId);
                  const focused = r.id === focusPayRunId;
                  const payment = paymentByRun.get(r.id);
                  return (
                    <tr
                      key={r.id}
                      id={`pay-run-${r.id}`}
                      data-focus={focused ? "true" : undefined}
                      className={`border-b border-[#ebecf0] last:border-0 dark:border-border ${focused ? "bg-[#deebff]/60 dark:bg-primary/10" : ""}`}
                    >
                      <td className="px-4 py-3">
                        <Link href="/employer/payroll/settings" className="font-medium text-[#0052cc] hover:underline dark:text-primary">
                          {payFrequencyLabel(schedule) || "Pay run"}
                        </Link>
                      </td>
                      <td className="px-3 py-3 text-[#172b4d] dark:text-foreground">
                        {fmtDate(r.periodStartsAt)} – {fmtDate(r.periodEndsAt)}
                      </td>
                      <td className="px-3 py-3 text-[#172b4d] tabular-nums dark:text-foreground">{fmtDate(r.payDate)}</td>
                      <td className="px-3 py-3 text-right tabular-nums">{aud(r.totals.grossCents)}</td>
                      <td className="px-3 py-3 text-right tabular-nums">{aud(r.totals.taxCents)}</td>
                      <td className="px-3 py-3 text-right tabular-nums">{aud(r.totals.superCents)}</td>
                      <td className="px-3 py-3 text-right font-medium tabular-nums">{aud(r.totals.netCents)}</td>
                      <td className="px-3 py-3">
                        <div className="flex flex-col gap-1">
                          <XeroStatusPill>{payRunStatusLabel(r.status)}</XeroStatusPill>
                          {r.synthetic ? (
                            <Badge tone="outline" className="w-fit">
                              Synthetic calc
                            </Badge>
                          ) : null}
                          {payment ? (
                            <Badge tone="outline" className="w-fit">
                              Sandbox payment: {payment.status}
                            </Badge>
                          ) : r.status === "finalised" ? (
                            <Badge tone="outline" className="w-fit">
                              Not paid (finalise ≠ payment)
                            </Badge>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <PayrollActions payRunId={r.id} status={r.status} paymentStatus={payment?.status} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </XeroPanel>
    </>
  );
}
