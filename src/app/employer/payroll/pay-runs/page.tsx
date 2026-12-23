import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requireEmployer } from "@/server/auth/session";
import { payrollWorkspace } from "@/server/payroll/live-workspace";
import { NewPayRunMenu } from "@/components/payroll/new-pay-run-menu";
import { aud, payFrequencyLabel, timesheetFilter } from "@/lib/payroll/display";
import { buildPayRunPicker } from "@/lib/payroll/pay-period";
import { getActivePayrollProvider, payrollConnectionSummary } from "@/lib/payroll/provider";
import { zonedParts } from "@/lib/workforce/intervals";
import { isUnlocked } from "@/server/auth/passcode";
import { XeroPageHeader, XeroPanel, XeroStatusPill } from "@/components/payroll/payroll-chrome";

export const metadata: Metadata = { title: "Pay employees · Payroll" };

function fmtDate(iso: string) {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00`);
  return d.toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" });
}

function periodCell(startIso: string, endIso: string) {
  const start = startIso.slice(0, 10);
  const end = endIso.slice(0, 10);
  const startDate = new Date(`${start}T12:00:00`);
  const endDate = new Date(`${end}T12:00:00`);
  const days = Math.round((endDate.getTime() - startDate.getTime()) / 86_400_000);
  if (days === 6) return `Week ending ${fmtDate(end)}`;
  return `${fmtDate(start)} – ${fmtDate(end)}`;
}

function listStatus(status: string) {
  if (status === "calculated" || status === "draft") return "Draft";
  if (status === "finalised") return "Payslips issued";
  if (status === "needs_recalculation") return "Needs recalc";
  if (status === "cancelled") return "Cancelled";
  if (status === "approved") return "Approved";
  if (status === "reversed") return "Reversed";
  return "Draft";
}

function dateParam(value?: string) {
  return value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : undefined;
}

export default async function PayEmployeesPage({
  searchParams,
}: {
  searchParams: Promise<{
    view?: string;
    new?: string;
    payRunId?: string;
    periodStart?: string;
    periodEnd?: string;
    payDate?: string;
    payScheduleId?: string;
  }>;
}) {
  const ctx = await requireEmployer("payroll:view");
  const { view, new: newKind, payRunId, periodStart, periodEnd, payDate, payScheduleId } = await searchParams;
  if (payRunId) redirect(`/employer/payroll/pay-runs/${payRunId}`);

  const draftOnly = view === "draft";
  const state = await payrollWorkspace(ctx.org, ctx.user);
  const tz = ctx.org.settings.timezone || "Australia/Sydney";
  const schedules = (state.paySchedules ?? []).filter((s) => s.orgId === ctx.org.id);
  const { loadManageWorkspace } = await import("@/server/queries/manage-workspace");
  const { payrollEmployeesForScope, payRunInPayrollScope } = await import("@/lib/workforce/manage-workspace");
  const manage = await loadManageWorkspace(ctx.org);
  const orgEmployees = (state.employees ?? []).filter((employee) => employee.orgId === ctx.org.id);
  const payrollPeople = payrollEmployeesForScope(orgEmployees, manage.payrollScope, manage.workplace?.id);
  const payrollIds = new Set(payrollPeople.map((employee) => employee.id));
  const timesheets = (state.timesheets ?? []).filter((t) => t.orgId === ctx.org.id && (manage.payrollScope === "company" || payrollIds.has(t.employeeId)));
  const pendingTs = timesheets.filter((t) => timesheetFilter(t) === "pending").length;
  const allRuns = (state.payRuns ?? []).filter(
    (p) => p.orgId === ctx.org.id && payRunInPayrollScope(p, orgEmployees, manage.payrollScope, manage.workplace?.id),
  );
  const today = zonedParts(new Date().toISOString(), tz).date;
  const picker = buildPayRunPicker(schedules, allRuns, timesheets, tz, today);
  const requestedStart = dateParam(periodStart);
  const runs = allRuns
    .filter((p) => (draftOnly ? p.status !== "finalised" && p.status !== "cancelled" : true))
    .sort((a, b) => b.payDate.localeCompare(a.payDate));
  const needsRecalc = runs.filter((r) => r.status === "needs_recalculation").length;
  const connection = payrollConnectionSummary(getActivePayrollProvider());
  const payments = (state.paymentSubmissions ?? []).filter((p) => p.orgId === ctx.org.id);
  const unlocked = await isUnlocked(ctx);
  const initialKind = newKind === "unscheduled" ? "unscheduled" : newKind === "regular" || periodStart ? "regular" : null;
  const draftCount = allRuns.filter((run) => run.status !== "finalised" && run.status !== "cancelled").length;
  const paymentByRun = new Map(payments.map((p) => [p.payRunId, p]));

  return (
    <>
      <XeroPageHeader
        title="Pay employees"
        actions={
          ctx.can("payroll:calculate") ? (
            <NewPayRunMenu
              picker={picker}
              pendingTimesheets={pendingTs}
              unlocked={unlocked}
              initialKind={initialKind}
              initialStart={requestedStart}
              initialScheduleId={payScheduleId}
            />
          ) : null
        }
      />

      <p className="mb-4 max-w-3xl text-[13px] leading-relaxed text-[#42526e] dark:text-muted-foreground">
        Finalising issues payslips. It does not pay wages, lodge STP, or pay super.
        {connection.status === "demo" ? " Rates are synthetic, and bank payment stays blocked until a real provider is connected." : ` ${connection.detail}`}
      </p>

      {(pendingTs > 0 || needsRecalc > 0) && (
        <div className="mb-4 rounded-lg border border-[#ff8b00]/45 bg-[#FFFAE6] px-4 py-3 text-[14px] text-[#172b4d] dark:border-warning-fg/40 dark:bg-warning-bg/40 dark:text-foreground">
          {needsRecalc > 0 ? (
            <p>
              {needsRecalc} pay run{needsRecalc === 1 ? "" : "s"} need recalculation before you finalise. Open the run and recalculate.
            </p>
          ) : null}
          {pendingTs > 0 ? (
            <p className={needsRecalc > 0 ? "mt-1" : undefined}>
              {pendingTs} timesheet{pendingTs === 1 ? "" : "s"} still need approval.{" "}
              <Link href="/employer/payroll/timesheets?status=pending" className="font-medium text-[#0052cc] hover:underline dark:text-primary">
                Review hours
              </Link>
            </p>
          ) : null}
        </div>
      )}

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Link
          href="/employer/payroll/pay-runs"
          aria-current={!draftOnly ? "page" : undefined}
          className={!draftOnly
            ? "inline-flex h-8 items-center rounded-md bg-[#0052cc] px-3 text-[13px] font-medium text-white"
            : "inline-flex h-8 items-center rounded-md bg-white px-3 text-[13px] font-medium text-[#172b4d] shadow-sm dark:bg-surface dark:text-foreground"}
        >
          All pay runs
        </Link>
        <Link
          href="/employer/payroll/pay-runs?view=draft"
          aria-current={draftOnly ? "page" : undefined}
          className={draftOnly
            ? "inline-flex h-8 items-center rounded-md bg-[#0052cc] px-3 text-[13px] font-medium text-white"
            : "inline-flex h-8 items-center rounded-md bg-white px-3 text-[13px] font-medium text-[#172b4d] shadow-sm dark:bg-surface dark:text-foreground"}
        >
          Draft{draftCount ? ` (${draftCount})` : ""}
        </Link>
      </div>

      <XeroPanel>
        {!runs.length ? (
          <p className="px-4 py-10 text-center text-[15px] text-[#6b7785]">
            {draftOnly ? "No drafts. Finalised pay runs stay on All pay runs." : "No pay runs yet. Use New pay run when approved hours are ready."}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full table-fixed text-left text-[14px]">
              <thead>
                <tr className="border-b border-[#dfe1e6] text-[#6b7785] dark:border-border">
                  <th className="w-[16%] px-4 py-3 font-medium">Frequency</th>
                  <th className="w-[22%] px-3 py-3 font-medium">Period</th>
                  <th className="w-[14%] px-3 py-3 font-medium">Payment date</th>
                  <th className="w-[11%] px-3 py-3 text-right font-medium">Wages</th>
                  <th className="w-[9%] px-3 py-3 text-right font-medium">Tax</th>
                  <th className="w-[10%] px-3 py-3 text-right font-medium">Super</th>
                  <th className="w-[11%] px-3 py-3 text-right font-medium">Net pay</th>
                  <th className="w-[12%] px-3 py-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {runs.map((r) => {
                  const runSchedule = schedules.find((s) => s.id === r.payScheduleId);
                  const payment = paymentByRun.get(r.id);
                  const href = `/employer/payroll/pay-runs/${r.id}`;
                  return (
                    <tr key={r.id} className="border-b border-[#ebecf0] last:border-0 dark:border-border">
                      <td className="px-4 py-3">
                        <Link href={runSchedule ? "/employer/payroll/settings?tab=pay-frequencies" : href} className="font-medium text-[#0052cc] hover:underline dark:text-primary">
                          {runSchedule ? payFrequencyLabel(runSchedule) : "Unscheduled"}
                        </Link>
                      </td>
                      <td className="px-3 py-3">
                        <Link href={href} className="font-medium text-[#0052cc] hover:underline dark:text-primary">
                          {periodCell(r.periodStartsAt, r.periodEndsAt)}
                        </Link>
                      </td>
                      <td className="px-3 py-3 text-[#172b4d] tabular-nums dark:text-foreground">{fmtDate(r.payDate)}</td>
                      <td className="px-3 py-3 text-right tabular-nums">{aud(r.totals.grossCents)}</td>
                      <td className="px-3 py-3 text-right tabular-nums">{aud(r.totals.taxCents)}</td>
                      <td className="px-3 py-3 text-right tabular-nums">{aud(r.totals.superCents)}</td>
                      <td className="px-3 py-3 text-right font-medium tabular-nums">{aud(r.totals.netCents)}</td>
                      <td className="px-3 py-3">
                        <XeroStatusPill tone={r.status === "needs_recalculation" ? "pending" : r.status === "cancelled" ? "declined" : "neutral"}>
                          {r.status === "finalised" && !payment ? "Not paid" : listStatus(r.status)}
                        </XeroStatusPill>
                        {payment ? <span className="mt-1 block text-[12px] text-[#6b7785]">Payment {payment.status}</span> : null}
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
