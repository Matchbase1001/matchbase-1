import type { Metadata } from "next";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { requireEmployer } from "@/server/auth/session";
import { payrollWorkspace } from "@/server/payroll/live-workspace";
import { aud, payRunStatusLabel } from "@/lib/payroll/display";
import { XeroPageHeader, XeroPanel, XeroStatusPill } from "@/components/payroll/payroll-chrome";

export const metadata: Metadata = { title: "Payroll history · Payroll" };

function fmtDay(raw: string): string {
  const day = raw.slice(0, 10);
  const d = new Date(`${day}T12:00:00`);
  if (Number.isNaN(d.getTime())) return day;
  return d.toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" });
}

export default async function PayrollHistoryPage() {
  const ctx = await requireEmployer("payroll:view");
  const state = await payrollWorkspace(ctx.org, ctx.user);
  const employees = (state.employees ?? []).filter((e) => e.orgId === ctx.org.id);
  const runs = (state.payRuns ?? [])
    .filter((r) => r.orgId === ctx.org.id && (r.status === "finalised" || r.status === "reversed" || r.status === "cancelled"))
    .sort((a, b) => b.payDate.localeCompare(a.payDate));
  const slips = (state.payslips ?? []).filter((p) => p.orgId === ctx.org.id);
  const abas = (state.abaExports ?? []).filter((a) => a.orgId === ctx.org.id);

  return (
    <>
      <XeroPageHeader title="Payroll history" />
      <XeroPanel className="mb-6">
        {!runs.length ? (
          <p className="px-4 py-10 text-center text-[15px] text-[#6b7785]">No payroll history yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-[14px]">
              <thead>
                <tr className="border-b border-[#dfe1e6] text-[#6b7785] dark:border-border">
                  <th className="px-4 py-3 font-medium">Pay date</th>
                  <th className="px-3 py-3 font-medium">Period</th>
                  <th className="px-3 py-3 text-right font-medium">Gross</th>
                  <th className="px-3 py-3 text-right font-medium">Net</th>
                  <th className="px-3 py-3 font-medium">Status</th>
                  <th className="px-3 py-3 font-medium">Payslips</th>
                </tr>
              </thead>
              <tbody>
                {runs.map((r) => (
                  <tr key={r.id} className="border-b border-[#ebecf0] last:border-0 dark:border-border">
                    <td className="px-4 py-3 tabular-nums">{fmtDay(r.payDate)}</td>
                    <td className="px-3 py-3 text-[#6b7785]">
                      {fmtDay(r.periodStartsAt)} – {fmtDay(r.periodEndsAt)}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">{aud(r.totals.grossCents)}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{aud(r.totals.netCents)}</td>
                    <td className="px-3 py-3">
                      <XeroStatusPill>{payRunStatusLabel(r.status)}</XeroStatusPill>
                      {r.synthetic ? <Badge tone="warning" className="ml-1.5">SYNTHETIC</Badge> : null}
                    </td>
                    <td className="px-3 py-3">{slips.filter((s) => s.payRunId === r.id).length}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </XeroPanel>

      <h2 className="mb-2 text-[17px] font-semibold text-[#172b4d] dark:text-foreground">Payslips</h2>
      <XeroPanel className="mb-6">
        {!slips.length ? (
          <p className="px-4 py-6 text-[14px] text-[#6b7785]">
            {runs.length
              ? "These finalised pay runs have no payslip records stored."
              : "Payslips appear when a pay run is finalised."}
          </p>
        ) : (
          <ul className="divide-y divide-[#ebecf0] text-[14px] dark:divide-border">
            {slips.map((s) => (
              <li key={s.id} className="flex flex-wrap justify-between gap-2 px-4 py-3">
                <Link href="/employer/payroll/employees" className="font-medium text-[#0052cc] hover:underline dark:text-primary">
                  {employees.find((e) => e.id === s.employeeId)?.fullName ?? s.employeeId}
                </Link>
                <span className="tabular-nums text-[#172b4d] dark:text-foreground">
                  Gross {aud(s.grossCents)} · Tax {aud(s.taxCents)} · Super {aud(s.superCents)} · Net {aud(s.netCents)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </XeroPanel>

      <h2 className="mb-2 text-[17px] font-semibold text-[#172b4d] dark:text-foreground">Bank file exports</h2>
      <XeroPanel>
        {!abas.length ? (
          <p className="px-4 py-6 text-[14px] text-[#6b7785]">No ABA exports yet. Export never marks wages paid.</p>
        ) : (
          <ul className="divide-y divide-[#ebecf0] text-[14px] dark:divide-border">
            {abas.map((a) => (
              <li key={a.id} className="flex flex-wrap gap-2 px-4 py-3">
                <span className="font-medium">{a.createdAt.slice(0, 10)}</span>
                <span className="text-[#6b7785]">pay run {a.payRunId.slice(0, 8)}…</span>
                <span className="tabular-nums">{aud(a.totalCents)}</span>
                <Badge>{a.externalStatus}</Badge>
              </li>
            ))}
          </ul>
        )}
      </XeroPanel>
    </>
  );
}
