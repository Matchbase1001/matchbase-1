import type { Metadata } from "next";
import Link from "next/link";
import { requireEmployer } from "@/server/auth/session";
import { db } from "@/server/demo/store";
import { wf } from "@/server/services/workforce";
import { PayrollActions } from "@/components/workforce/actions";
import { aud, payFrequencyLabel, payRunStatusLabel } from "@/lib/payroll/display";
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
  searchParams: Promise<{ view?: string }>;
}) {
  const ctx = await requireEmployer("payroll:view");
  const { view } = await searchParams;
  const draftOnly = view === "draft";
  const state = wf(db());
  const schedules = (state.paySchedules ?? []).filter((s) => s.orgId === ctx.org.id);
  const scheduleOpts = schedules.map((s) => ({ id: s.id, label: `${s.label} (${s.frequency})` }));
  const runs = (state.payRuns ?? [])
    .filter((p) => p.orgId === ctx.org.id)
    .filter((p) => (draftOnly ? p.status !== "finalised" && p.status !== "cancelled" : true))
    .sort((a, b) => b.payDate.localeCompare(a.payDate));

  return (
    <>
      <XeroPageHeader
        title="Pay employees"
        actions={<XeroPrimaryButton href="#new-pay-run">New pay run</XeroPrimaryButton>}
      />

      <XeroPanel className="relative mb-4 p-5">
        <p className="pr-8 text-[17px] font-semibold text-[#172b4d] dark:text-foreground">Manage and process employees’ pay in a pay run.</p>
        <p className="mt-2 max-w-3xl text-[14px] text-[#6b7785]">
          A pay run calculates wages, deductions, tax and superannuation for a period, then lets you finalise payslips. Live ATO lodging stays blocked in this demo.
        </p>
      </XeroPanel>

      <div className="mb-3 rounded-lg border border-[#ff5630]/40 bg-white p-4 shadow-sm dark:border-danger-fg/40 dark:bg-surface">
        <div className="flex gap-3">
          <span className="mt-0.5 w-1 shrink-0 rounded-full bg-[#ff5630]" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-semibold text-[#172b4d] dark:text-foreground">Action required: Set up Single Touch Payroll (STP).</p>
            <p className="mt-1 text-[14px] text-[#6b7785]">ATO reporting requirements apply when you go live. STP is not configured in this demo.</p>
            <div className="mt-3 flex justify-end">
              <Link href="/employer/payroll/stp" className="text-[14px] font-medium text-[#0052cc] hover:underline dark:text-primary">
                Set up STP
              </Link>
            </div>
          </div>
        </div>
      </div>

      <div className="mb-5 rounded-lg border border-[#dfe1e6] bg-white p-4 shadow-sm dark:border-border dark:bg-surface">
        <p className="text-[15px] font-semibold text-[#172b4d] dark:text-foreground">Review qualifying earnings for Payday super.</p>
        <p className="mt-1 text-[14px] text-[#6b7785]">Super on each run uses the synthetic rule pack until live rates are reviewed.</p>
        <div className="mt-3 flex justify-end gap-4">
          <Link href="/employer/payroll/super" className="text-[14px] font-medium text-[#0052cc] hover:underline dark:text-primary">
            Go to review tool
          </Link>
        </div>
      </div>

      <div id="new-pay-run" className="mb-5 scroll-mt-24">
        <XeroPanel className="p-5">
          <h2 className="mb-3 text-[15px] font-semibold text-[#172b4d] dark:text-foreground">New pay run</h2>
          <PayrollActions schedules={scheduleOpts} />
        </XeroPanel>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <XeroFilterPill href="/employer/payroll/pay-runs" active={!draftOnly}>
          All pay runs
        </XeroFilterPill>
        <XeroFilterPill href="/employer/payroll/pay-runs?view=draft" active={draftOnly}>
          Draft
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
                  return (
                    <tr key={r.id} className="border-b border-[#ebecf0] last:border-0 dark:border-border">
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
                        <XeroStatusPill>{payRunStatusLabel(r.status)}</XeroStatusPill>
                      </td>
                      <td className="px-3 py-3">
                        <PayrollActions payRunId={r.id} status={r.status} />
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
