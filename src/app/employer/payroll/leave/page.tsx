import type { Metadata } from "next";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { requireEmployer } from "@/server/auth/session";
import { payrollWorkspace } from "@/server/payroll/live-workspace";
import { LeaveEmployerActions } from "@/components/workforce/actions";
import { LeaveIntroBanner, LeaveNewRequestButton } from "@/components/payroll/leave-new-request";
import { XeroPageHeader, XeroPanel, XeroSearch } from "@/components/payroll/payroll-chrome";
import { leaveBalanceView } from "@/lib/workforce/leave-balance";

export const metadata: Metadata = { title: "Leave · Payroll" };

export default async function PayrollLeavePage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; q?: string; highlight?: string; leaveId?: string; employeeId?: string }>;
}) {
  const ctx = await requireEmployer("payroll:view");
  const { tab: tabParam, q, highlight, leaveId, employeeId } = await searchParams;
  const focusLeaveId = highlight || leaveId;
  const tab = tabParam === "history" ? "history" : "current";
  const query = (q ?? "").trim().toLowerCase();
  const state = await payrollWorkspace(ctx.org, ctx.user);
  const employees = (state.employees ?? []).filter((e) => e.orgId === ctx.org.id && e.status === "active");
  const now = Date.now();

  const allRows = employees
    .flatMap((e) => e.leave.map((l) => ({ e, l })))
    .filter(({ e, l }) => !query || e.fullName.toLowerCase().includes(query) || l.kind.toLowerCase().includes(query))
    .filter(({ e }) => !employeeId || e.id === employeeId)
    .sort((a, b) => {
      if (focusLeaveId) {
        const af = a.l.id === focusLeaveId ? 0 : 1;
        const bf = b.l.id === focusLeaveId ? 0 : 1;
        if (af !== bf) return af - bf;
      }
      return b.l.startsAt.localeCompare(a.l.startsAt);
    });

  const rows = allRows.filter(({ l }) => {
    if (focusLeaveId && l.id === focusLeaveId) return true;
    const end = new Date(l.endsAt).getTime();
    if (tab === "history") {
      return l.status === "declined" || l.status === "withdrawn" || (l.status !== "pending" && end < now);
    }
    // Current: pending, or approved leave that hasn't ended yet
    return l.status === "pending" || (l.status === "approved" && end >= now);
  });

  const qSuffix = query ? `&q=${encodeURIComponent(query)}` : "";
  const profiles = state.payrollProfiles ?? [];
  const requestEmployees = employees.map((e) => {
    const view = leaveBalanceView(e);
    const ordinary = profiles.find((p) => p.employeeId === e.id)?.payTemplate?.earnings.find((line) => line.hoursPerWeek > 0)?.hoursPerWeek;
    return { id: e.id, name: e.fullName, ...view, ordinaryHoursPerWeek: ordinary };
  });

  return (
    <>
      <XeroPageHeader
        title="Leave"
        tabs={[
          { href: `/employer/payroll/leave?tab=current${qSuffix}`, label: "Current", active: tab === "current" },
          { href: `/employer/payroll/leave?tab=history${qSuffix}`, label: "History", active: tab === "history" },
        ]}
        actions={<LeaveNewRequestButton employees={requestEmployees} />}
      />

      <LeaveIntroBanner />

      <div className="mb-3 flex flex-wrap items-center gap-3 rounded-lg border border-[#dfe1e6] bg-[#f4f5f7] px-3 py-2.5 dark:border-border dark:bg-surface-subtle">
        <XeroSearch action="/employer/payroll/leave" defaultValue={q ?? ""} hidden={{ tab }} />
      </div>

      <XeroPanel>
        {!rows.length ? (
          <div className="px-4 py-14 text-center">
            <p className="text-[16px] font-semibold text-[#172b4d] dark:text-foreground">
              {tab === "current" ? "No current leave to display" : "No leave history to display"}
            </p>
            <p className="mt-1 text-[14px] text-[#6b7785]">Add leave for one or more employees.</p>
            <div className="mt-5 flex justify-center">
              <LeaveNewRequestButton
                variant="outline"
                employees={requestEmployees}
              />
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-[14px]">
              <thead>
                <tr className="border-b border-[#dfe1e6] text-[#6b7785] dark:border-border">
                  <th className="px-4 py-3 font-medium">Employee</th>
                  <th className="px-3 py-3 font-medium">Type</th>
                  <th className="px-3 py-3 font-medium">Period</th>
                  <th className="px-3 py-3 font-medium">Hours</th>
                  <th className="px-3 py-3 font-medium">Status</th>
                  <th className="px-3 py-3 font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ e, l }) => (
                  <tr
                    key={l.id}
                    id={`leave-${l.id}`}
                    data-focus={l.id === focusLeaveId ? "true" : undefined}
                    className={`border-b border-[#ebecf0] last:border-0 dark:border-border ${l.id === focusLeaveId ? "bg-[#deebff]/60 dark:bg-primary/10" : ""}`}
                  >
                    <td className="px-4 py-3">
                      <Link
                        href={`/employer/payroll/employees/${e.id}`}
                        className="font-medium text-[#0052cc] hover:underline dark:text-primary"
                      >
                        {e.fullName}
                      </Link>
                    </td>
                    <td className="px-3 py-3">
                      {l.kind}
                      {l.reportedAbsence ? (
                        <Badge tone="warning" className="ml-1.5">
                          absence
                        </Badge>
                      ) : null}
                    </td>
                    <td className="px-3 py-3 text-[#6b7785]">
                      {new Date(l.startsAt).toLocaleString("en-AU")} – {new Date(l.endsAt).toLocaleString("en-AU")}
                    </td>
                    <td className="px-3 py-3 text-[#6b7785]">{l.hours != null ? l.hours : "—"}</td>
                    <td className="px-3 py-3">
                      <Badge tone={l.status === "approved" ? "positive" : l.status === "declined" ? "danger" : "warning"}>
                        {l.status}
                      </Badge>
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
