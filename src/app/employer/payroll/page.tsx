import type { Metadata } from "next";
import Link from "next/link";
import { requireEmployer } from "@/server/auth/session";
import { db } from "@/server/demo/store";
import { wf } from "@/server/services/workforce";
import { aud, employeePayrollTab, payRunStatusLabel, timesheetFilter } from "@/lib/payroll/display";
import { SYNTHETIC_RULE_PACK } from "@/lib/payroll/calc";
import { XeroPageHeader, XeroPanel, XeroPrimaryButton } from "@/components/payroll/payroll-chrome";

export const metadata: Metadata = { title: "Payroll overview" };

export default async function PayrollOverviewPage() {
  const ctx = await requireEmployer("payroll:view");
  const state = wf(db());
  const employees = (state.employees ?? []).filter((e) => e.orgId === ctx.org.id);
  const current = employees.filter((e) => employeePayrollTab(e) === "current").length;
  const onboarding = employees.filter((e) => employeePayrollTab(e) === "onboarding").length;
  const timesheets = (state.timesheets ?? []).filter((t) => t.orgId === ctx.org.id);
  const pendingTs = timesheets.filter((t) => timesheetFilter(t) === "pending").length;
  const runs = (state.payRuns ?? []).filter((p) => p.orgId === ctx.org.id);
  const draftRuns = runs.filter((r) => r.status === "draft" || r.status === "calculated" || r.status === "needs_recalculation");

  return (
    <>
      <XeroPageHeader
        title="Payroll overview"
        actions={<XeroPrimaryButton href="/employer/payroll/pay-runs">Pay employees</XeroPrimaryButton>}
      />

      <div className="mb-4 rounded-lg border border-[#ff8b00]/35 bg-[#fffae6] px-4 py-3 text-[14px] text-[#172b4d] dark:border-warning-fg/40 dark:bg-warning-bg dark:text-warning-fg">
        Live payroll is blocked. Rule pack: {SYNTHETIC_RULE_PACK.label}. ABA export never marks wages paid.
      </div>

      <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { href: "/employer/payroll/employees?tab=current", label: "Current employees", value: current },
          { href: "/employer/payroll/employees?tab=onboarding", label: "Onboarding", value: onboarding },
          { href: "/employer/payroll/timesheets?status=pending", label: "Pending timesheets", value: pendingTs },
          { href: "/employer/payroll/pay-runs?view=draft", label: "Open pay runs", value: draftRuns.length },
        ].map((s) => (
          <Link
            key={s.href}
            href={s.href}
            className="rounded-lg border border-[#dfe1e6] bg-white p-4 shadow-sm hover:border-[#4c9aff] dark:border-border dark:bg-surface"
          >
            <p className="text-[13px] text-[#6b7785]">{s.label}</p>
            <p className="mt-1 text-[28px] font-semibold text-[#172b4d] tabular-nums dark:text-foreground">{s.value}</p>
          </Link>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <XeroPanel className="p-5">
          <h2 className="text-[17px] font-semibold text-[#172b4d] dark:text-foreground">Pay employees</h2>
          <p className="mt-1 text-[14px] text-[#6b7785]">Open runs from approved timesheets and pay schedules.</p>
          <ul className="mt-3 space-y-2">
            {draftRuns.slice(0, 4).map((r) => (
              <li key={r.id}>
                <Link href="/employer/payroll/pay-runs" className="flex justify-between gap-2 rounded-md px-2 py-2 text-[14px] hover:bg-[#f4f5f7] dark:hover:bg-neutral-bg">
                  <span>
                    {r.periodStartsAt.slice(0, 10)} – {r.periodEndsAt.slice(0, 10)} · {payRunStatusLabel(r.status)}
                  </span>
                  <span className="tabular-nums">{aud(r.totals.netCents)}</span>
                </Link>
              </li>
            ))}
            {!draftRuns.length ? <li className="text-[14px] text-[#6b7785]">No open pay runs.</li> : null}
          </ul>
          <Link href="/employer/payroll/pay-runs" className="mt-3 inline-block text-[14px] font-medium text-[#0052cc] hover:underline dark:text-primary">
            Go to Pay employees
          </Link>
        </XeroPanel>

        <XeroPanel className="p-5">
          <h2 className="text-[17px] font-semibold text-[#172b4d] dark:text-foreground">Jump to</h2>
          <ul className="mt-3 space-y-2 text-[15px]">
            <li>
              <Link className="text-[#0052cc] hover:underline dark:text-primary" href="/employer/payroll/employees">
                Employees
              </Link>
            </li>
            <li>
              <Link className="text-[#0052cc] hover:underline dark:text-primary" href="/employer/payroll/leave">
                Leave
              </Link>
            </li>
            <li>
              <Link className="text-[#0052cc] hover:underline dark:text-primary" href="/employer/payroll/timesheets">
                Timesheets
              </Link>
            </li>
            <li>
              <Link className="text-[#0052cc] hover:underline dark:text-primary" href="/employer/payroll/super">
                Superannuation
              </Link>
            </li>
            <li>
              <Link className="text-[#0052cc] hover:underline dark:text-primary" href="/employer/payroll/stp">
                Single Touch Payroll
              </Link>
            </li>
            <li>
              <Link className="text-[#0052cc] hover:underline dark:text-primary" href="/employer/payroll/history">
                Payroll history
              </Link>
            </li>
            <li>
              <Link className="text-[#0052cc] hover:underline dark:text-primary" href="/employer/payroll/settings">
                Payroll settings
              </Link>
            </li>
          </ul>
        </XeroPanel>
      </div>
    </>
  );
}
