import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUp } from "lucide-react";
import { AuthorizationError, requireEmployer } from "@/server/auth/session";
import { payrollWorkspace } from "@/server/payroll/live-workspace";
import { readinessFor } from "@/server/services/workforce";
import {
  actionRequiredForEmployee,
  employeePayrollTab,
  nextPaymentDate,
  payFrequencyLabel,
  splitName,
  type EmployeePayrollTab,
} from "@/lib/payroll/display";
import {
  XeroGhostButton,
  XeroPageHeader,
  XeroPanel,
  XeroSearch,
} from "@/components/payroll/payroll-chrome";
import { MoveToCurrentButton } from "@/components/payroll/move-to-current-button";
import { NewEmployeeMenu } from "@/components/payroll/new-employee-menu";

export const metadata: Metadata = { title: "Employees · Payroll" };

const TABS: { id: EmployeePayrollTab; label: string }[] = [
  { id: "current", label: "Current" },
  { id: "onboarding", label: "Onboarding" },
  { id: "past", label: "Past" },
];

function fmtPayDate(raw: string): string {
  if (!raw || raw === "—" || raw.startsWith("Next ")) return raw;
  const d = new Date(`${raw}T12:00:00`);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" });
}

export default async function PayrollEmployeesPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; q?: string; workspace?: string }>;
}) {
  const ctx = await requireEmployer();
  if (!ctx.can("payroll:view") && !ctx.can("employees:view")) {
    throw new AuthorizationError("Your access doesn't include viewing employees.");
  }
  const { tab: tabParam, q, workspace: workspaceParam } = await searchParams;
  const tab: EmployeePayrollTab = TABS.some((t) => t.id === tabParam) ? (tabParam as EmployeePayrollTab) : "current";
  const state = await payrollWorkspace(ctx.org, ctx.user);
  const schedules = state.paySchedules ?? [];
  const runs = (state.payRuns ?? []).filter((r) => r.orgId === ctx.org.id);
  const query = (q ?? "").trim().toLowerCase();

  const { loadManageWorkspace } = await import("@/server/queries/manage-workspace");
  const { payrollEmployeesForScope } = await import("@/lib/workforce/manage-workspace");
  const manage = await loadManageWorkspace(ctx.org);
  const scoped = payrollEmployeesForScope(
    (state.employees ?? []).filter((e) => e.orgId === ctx.org.id && e.status !== "onboarding" && e.status !== "pending"),
    manage.payrollScope,
    manage.workplace?.id,
  );
  const all =
    manage.payrollScope === "company" && workspaceParam
      ? scoped.filter((employee) => !employee.workplaceIds.length || employee.workplaceIds.includes(workspaceParam))
      : scoped;
  const rows = all
    .filter((e) => employeePayrollTab(e) === tab)
    .filter((e) => !query || e.fullName.toLowerCase().includes(query) || e.email.toLowerCase().includes(query))
    .sort((a, b) => splitName(a.fullName).firstName.localeCompare(splitName(b.fullName).firstName));

  const qSuffix = query ? `&q=${encodeURIComponent(query)}` : "";

  return (
    <>
      <XeroPageHeader
        title="Employees"
        tabs={TABS.map((t) => ({
          href: `/employer/payroll/employees?tab=${t.id}${qSuffix}`,
          label: t.label,
          active: tab === t.id,
        }))}
        actions={
          <>
            <XeroGhostButton href="/employer/payroll/history">Payment summaries</XeroGhostButton>
            <NewEmployeeMenu />
          </>
        }
      />

      <XeroPanel>
        <div className="flex flex-wrap items-center gap-3 border-b border-[#dfe1e6] p-4 dark:border-border">
          <XeroSearch action="/employer/payroll/employees" defaultValue={q ?? ""} hidden={{ tab, ...(workspaceParam ? { workspace: workspaceParam } : {}) }} />
          {manage.payrollScope === "company" && (ctx.org.workplaces?.length ?? 0) > 1 ? (
            <div className="flex flex-wrap gap-2 text-[13px]">
              <Link href={`/employer/payroll/employees?tab=${tab}${qSuffix}`} className={!workspaceParam ? "font-medium text-[#0052cc]" : "text-[#6b7785] hover:underline"}>
                All workspaces
              </Link>
              {(ctx.org.workplaces ?? []).map((workplace) => (
                <Link
                  key={workplace.id}
                  href={`/employer/payroll/employees?tab=${tab}${qSuffix}&workspace=${encodeURIComponent(workplace.id)}`}
                  className={workspaceParam === workplace.id ? "font-medium text-[#0052cc]" : "text-[#6b7785] hover:underline"}
                >
                  {workplace.label}
                </Link>
              ))}
            </div>
          ) : null}
          <XeroGhostButton href="/employer/payroll/employees/new?mode=invite">Invite to Matchbase</XeroGhostButton>
          <XeroGhostButton href="/employer/payroll/settings">Update pay rates</XeroGhostButton>
        </div>

        {!rows.length ? (
          <p className="px-4 py-10 text-center text-[15px] text-[#6b7785]">No {tab} employees.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full table-fixed text-left text-[14px]">
              <thead>
                <tr className="border-b border-[#dfe1e6] text-[#6b7785] dark:border-border dark:text-muted-foreground">
                  <th className="w-10 px-4 py-3 font-normal">
                    <span className="sr-only">Select</span>
                  </th>
                  <th className="w-[12%] px-3 py-3 font-medium">
                    <span className="inline-flex items-center gap-1">
                      First name <ArrowUp className="size-3.5" aria-hidden />
                    </span>
                  </th>
                  <th className="w-[12%] px-3 py-3 font-medium">Last name</th>
                  <th className="px-3 py-3 font-medium">Email</th>
                  <th className="w-[11%] px-3 py-3 font-medium">Employee group</th>
                  <th className="w-[12%] px-3 py-3 font-medium">Pay frequency</th>
                  <th className="w-[15%] px-3 py-3 font-medium">Next payment date</th>
                  <th className="w-[9.5rem] px-3 py-3 font-medium">Action required</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((e) => {
                  const { firstName, lastName } = splitName(e.fullName);
                  const profile = (state.payrollProfiles ?? []).find((p) => p.employeeId === e.id);
                  const schedule = schedules.find((s) => s.id === profile?.payScheduleId);
                  const readiness = readinessFor(state, e);
                  const action = actionRequiredForEmployee(e, profile, readiness.blockers.length);
                  return (
                    <tr key={e.id} className="border-b border-[#ebecf0] last:border-0 hover:bg-[#fafbfc] dark:border-border dark:hover:bg-surface-subtle">
                      <td className="px-4 py-3">
                        <input type="checkbox" className="size-4 rounded border-[#dfe1e6]" aria-label={`Select ${e.fullName}`} />
                      </td>
                      <td className="px-3 py-3">
                      <Link href={`/employer/payroll/employees/${e.id}`} className="font-medium text-[#0052cc] hover:underline dark:text-primary">
                        {firstName}
                      </Link>
                      </td>
                      <td className="px-3 py-3 text-[#172b4d] dark:text-foreground">{lastName || ""}</td>
                      <td className="truncate px-3 py-3 text-[#172b4d] dark:text-foreground" title={e.email || undefined}>{e.email || ""}</td>
                      <td className="px-3 py-3 text-[#6b7785]" />
                      <td className="px-3 py-3 text-[#172b4d] dark:text-foreground">{payFrequencyLabel(schedule)}</td>
                      <td className="px-3 py-3 text-[#172b4d] tabular-nums dark:text-foreground">{fmtPayDate(nextPaymentDate(schedule, runs))}</td>
                      <td className="px-3 py-3 whitespace-normal text-[#172b4d] dark:text-foreground">
                        {tab === "onboarding" && (e.status === "onboarding" || e.status === "pending") ? (
                          <MoveToCurrentButton employeeId={e.id} employeeName={e.fullName} variant="compact" />
                        ) : (
                          action || ""
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <p className="border-t border-[#dfe1e6] px-4 py-3 text-[13px] text-[#6b7785] dark:border-border dark:text-muted-foreground">
          Showing {rows.length} employee{rows.length === 1 ? "" : "s"}
          {" | "}
          <span className="italic">* Employees without email addresses can&apos;t be invited. Add email on their profile in My Team.</span>
        </p>
      </XeroPanel>
    </>
  );
}
