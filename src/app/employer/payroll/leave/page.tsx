import type { Metadata } from "next";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { requireEmployer } from "@/server/auth/session";
import { db } from "@/server/demo/store";
import { wf } from "@/server/services/workforce";
import { LeaveEmployerActions } from "@/components/workforce/actions";
import { XeroPageHeader, XeroPanel } from "@/components/payroll/payroll-chrome";

export const metadata: Metadata = { title: "Leave · Payroll" };

export default async function PayrollLeavePage() {
  const ctx = await requireEmployer("payroll:view");
  const state = wf(db());
  const employees = (state.employees ?? []).filter((e) => e.orgId === ctx.org.id);
  const rows = employees
    .flatMap((e) => e.leave.map((l) => ({ e, l })))
    .sort((a, b) => b.l.startsAt.localeCompare(a.l.startsAt));

  return (
    <>
      <XeroPageHeader title="Leave" />
      <XeroPanel>
        {!rows.length ? (
          <p className="px-4 py-10 text-center text-[15px] text-[#6b7785]">No leave recorded.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-[14px]">
              <thead>
                <tr className="border-b border-[#dfe1e6] text-[#6b7785] dark:border-border">
                  <th className="px-4 py-3 font-medium">Employee</th>
                  <th className="px-3 py-3 font-medium">Type</th>
                  <th className="px-3 py-3 font-medium">Period</th>
                  <th className="px-3 py-3 font-medium">Status</th>
                  <th className="px-3 py-3 font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ e, l }) => (
                  <tr key={l.id} className="border-b border-[#ebecf0] last:border-0 dark:border-border">
                    <td className="px-4 py-3">
                      <Link href="/employer/payroll/employees" className="font-medium text-[#0052cc] hover:underline dark:text-primary">
                        {e.fullName}
                      </Link>
                    </td>
                    <td className="px-3 py-3">
                      {l.kind}
                      {l.reportedAbsence ? <Badge tone="warning" className="ml-1.5">absence</Badge> : null}
                    </td>
                    <td className="px-3 py-3 text-[#6b7785]">
                      {new Date(l.startsAt).toLocaleString("en-AU")} – {new Date(l.endsAt).toLocaleString("en-AU")}
                    </td>
                    <td className="px-3 py-3">
                      <Badge tone={l.status === "approved" ? "positive" : l.status === "declined" ? "danger" : "warning"}>{l.status}</Badge>
                    </td>
                    <td className="px-3 py-3">
                      {l.status === "pending" && ctx.can("roster:edit") ? <LeaveEmployerActions leaveId={l.id} /> : "—"}
                    </td>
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
