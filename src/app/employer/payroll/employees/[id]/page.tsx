import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireEmployer } from "@/server/auth/session";
import { db } from "@/server/demo/store";
import { wf } from "@/server/services/workforce";
import { aud, nextPaymentDate, payFrequencyLabel } from "@/lib/payroll/display";
import { buildWeekGrid, weekMondayDate } from "@/lib/payroll/timesheet-week";
import {
  EMPLOYEE_TABS,
  EmployeeProfileShell,
  type EmployeeTabId,
} from "@/components/payroll/employee-profile-shell";
import {
  BankTabForm,
  DetailsTabForm,
  EmploymentTabForm,
  PayTemplateTab,
  TaxesTabForm,
} from "@/components/payroll/employee-tab-forms";
import { LeaveEmployerActions } from "@/components/workforce/actions";
import { Badge } from "@/components/ui/badge";
import { XeroPanel } from "@/components/payroll/payroll-chrome";

export const metadata: Metadata = { title: "Employee · Payroll" };

export default async function PayrollEmployeeProfilePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const ctx = await requireEmployer("payroll:view");
  const { id } = await params;
  const { tab: tabParam } = await searchParams;
  const tab = (EMPLOYEE_TABS.some((t) => t.id === tabParam) ? tabParam : "details") as EmployeeTabId;

  const state = wf(db());
  const employee = (state.employees ?? []).find((e) => e.id === id && e.orgId === ctx.org.id);
  if (!employee) notFound();

  const profile = (state.payrollProfiles ?? []).find((p) => p.employeeId === employee.id);
  const schedules = (state.paySchedules ?? []).filter((s) => s.orgId === ctx.org.id);
  const schedule = schedules.find((s) => s.id === profile?.payScheduleId) ?? schedules[0];
  const runs = (state.payRuns ?? []).filter((r) => r.orgId === ctx.org.id);
  const slips = (state.payslips ?? []).filter((p) => p.orgId === ctx.org.id && p.employeeId === employee.id);
  const peers = (state.employees ?? [])
    .filter((e) => e.orgId === ctx.org.id)
    .map((e) => ({ id: e.id, name: e.fullName }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const tz = ctx.org.settings.timezone || "Australia/Sydney";
  const entries = (state.timesheets ?? []).filter((t) => t.employeeId === employee.id && t.status !== "returned");
  const monday = entries[0] ? weekMondayDate(entries[0].startsAt, entries[0].timezone || tz) : weekMondayDate(new Date().toISOString(), tz);
  const grid = buildWeekGrid(entries, monday, tz);
  const sat = grid.rows.find((r) => r.rate === "Saturday")?.total ?? 0;
  const sun = grid.rows.find((r) => r.rate === "Sunday")?.total ?? 0;
  const ordinary = grid.rows.find((r) => r.rate === "Ordinary hours")?.total ?? 0;

  const empProp = {
    id: employee.id,
    fullName: employee.fullName,
    email: employee.email,
    title: employee.title,
    middleName: employee.middleName,
    dateOfBirth: employee.dateOfBirth,
    gender: employee.gender,
    mobile: employee.mobile,
    phone: employee.phone,
    address: employee.address,
    roleTitle: employee.roleTitle,
    startDate: employee.startDate,
    inviteToSelfService: employee.inviteToSelfService,
    emergencyContact: employee.emergencyContact,
  };

  const profileProp = profile
    ? {
        classification: profile.classification,
        payScheduleId: profile.payScheduleId,
        incomeType: profile.incomeType,
        employmentBasis: profile.employmentBasis,
        ordinaryEarningsRate: profile.ordinaryEarningsRate,
        residencyStatus: profile.residencyStatus,
        taxScaleType: profile.taxScaleType,
        taxDeclarationStatus: profile.taxDeclarationStatus,
        bankStatus: profile.bankStatus,
        bankMasked: profile.bankMasked,
        bankStatementText: profile.bankStatementText,
        bankAccountName: profile.bankAccountName,
        superStatus: profile.superStatus,
        superFundLabel: profile.superFundLabel,
      }
    : undefined;

  return (
    <EmployeeProfileShell
      employeeId={employee.id}
      employeeName={employee.fullName}
      nextPayDay={(() => {
        const raw = nextPaymentDate(schedule, runs);
        if (!raw || raw === "—" || raw.startsWith("Next ")) return raw;
        return new Date(`${raw}T12:00:00`).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" });
      })()}
      peers={peers}
      tab={tab}
    >
      {tab === "details" ? <DetailsTabForm employee={empProp} /> : null}
      {tab === "employment" ? (
        <EmploymentTabForm
          employee={empProp}
          profile={profileProp}
          schedules={schedules.map((s) => ({ id: s.id, label: payFrequencyLabel(s) }))}
        />
      ) : null}
      {tab === "taxes" ? <TaxesTabForm employeeId={employee.id} profile={profileProp} /> : null}
      {tab === "leave" ? (
        <div className="space-y-4">
          <XeroPanel className="p-5">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-[16px] font-semibold">Leave Balances</h2>
              <button type="button" className="rounded-md border border-[#dfe1e6] px-3 py-1.5 text-[14px] font-medium dark:border-border">
                Assign Leave Type
              </button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <p className="text-[13px] text-[#6b7785]">Annual Leave</p>
                <p className="text-[15px] font-medium text-[#0052cc] dark:text-primary">0 Hours</p>
              </div>
              <div>
                <p className="text-[13px] text-[#6b7785]">Personal (Sick/Carer&apos;s) Leave</p>
                <p className="text-[15px] font-medium text-[#0052cc] dark:text-primary">0 Hours</p>
              </div>
            </div>
            <p className="mt-2 text-[12px] text-[#6b7785]">Balances are not invented — leave requests below are live records only.</p>
          </XeroPanel>
          <XeroPanel>
            <div className="flex items-center justify-between border-b border-[#dfe1e6] px-4 py-3 dark:border-border">
              <h2 className="text-[16px] font-semibold">Leave</h2>
              <Link href="/employer/payroll/leave" className="rounded-md border border-[#0052cc] px-3 py-1.5 text-[14px] font-medium text-[#0052cc] dark:border-primary dark:text-primary">
                New Request
              </Link>
            </div>
            {!employee.leave.length ? (
              <div className="px-4 py-10 text-center text-[14px] text-[#6b7785]">
                <p className="font-medium text-[#172b4d] dark:text-foreground">No current leave to display</p>
                <p className="mt-1">Add leave for one or more employees.</p>
              </div>
            ) : (
              <ul className="divide-y divide-[#ebecf0] text-[14px] dark:divide-border">
                {employee.leave.map((l) => (
                  <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                    <span>
                      {l.kind} · {new Date(l.startsAt).toLocaleDateString("en-AU")} – {new Date(l.endsAt).toLocaleDateString("en-AU")}
                    </span>
                    <span className="flex items-center gap-2">
                      <Badge tone={l.status === "approved" ? "positive" : l.status === "declined" ? "danger" : "warning"}>{l.status}</Badge>
                      {l.status === "pending" && ctx.can("roster:edit") ? <LeaveEmployerActions leaveId={l.id} /> : null}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </XeroPanel>
        </div>
      ) : null}
      {tab === "bank" ? <BankTabForm employeeId={employee.id} profile={profileProp} employeeName={employee.fullName} /> : null}
      {tab === "payslips" ? (
        <XeroPanel>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#dfe1e6] px-4 py-3 dark:border-border">
            <h2 className="text-[16px] font-semibold">Payslip History</h2>
            <button type="button" className="rounded-md bg-[#0052cc] px-3 py-1.5 text-[14px] font-medium text-white dark:bg-primary">
              Download selected payslips
            </button>
          </div>
          {!slips.length ? (
            <p className="px-4 py-10 text-center text-[14px] text-[#6b7785]">No payslips yet — finalise a pay run that includes this employee.</p>
          ) : (
            <table className="w-full text-left text-[14px]">
              <thead>
                <tr className="border-b border-[#dfe1e6] text-[#6b7785] dark:border-border">
                  <th className="px-4 py-2 font-medium">Period</th>
                  <th className="px-3 py-2 font-medium">Payment date</th>
                  <th className="px-3 py-2 text-right font-medium">Total pay</th>
                </tr>
              </thead>
              <tbody>
                {slips.map((s) => {
                  const run = runs.find((r) => r.id === s.payRunId);
                  return (
                    <tr key={s.id} className="border-b border-[#ebecf0] dark:border-border">
                      <td className="px-4 py-2.5">
                        {run ? `${run.periodStartsAt.slice(0, 10)} – ${run.periodEndsAt.slice(0, 10)}` : s.payRunId}
                      </td>
                      <td className="px-3 py-2.5">{run?.payDate.slice(0, 10) ?? s.createdAt.slice(0, 10)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{aud(s.netCents)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </XeroPanel>
      ) : null}
      {tab === "pay-template" ? (
        <PayTemplateTab
          ordinaryRate={profile?.ordinaryEarningsRate ?? "Ordinary hours"}
          ordinaryHours={ordinary}
          saturdayHours={sat}
          sundayHours={sun}
        />
      ) : null}
      {tab === "opening-balances" ? (
        <XeroPanel className="p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-[16px] font-semibold">Opening Balances</h2>
            <span className="text-[13px] text-[#0052cc] dark:text-primary">Learn more</span>
          </div>
          <p className="mb-4 text-[14px] text-[#6b7785]">
            Use opening balances when migrating from another payroll system. Demo stores status only — enter YTD via pay runs when ready.
          </p>
          <label className="mb-1 block text-[13px] font-semibold">
            {employee.fullName.split(" ")[0]}&apos;s opening balances start date
          </label>
          <input type="date" defaultValue={employee.startDate.slice(0, 10)} className="h-10 w-full max-w-xs rounded-md border border-[#dfe1e6] px-3 text-[14px] dark:border-border" />
          <p className="mt-1 text-[12px] text-[#6b7785]">This should be the last payment date in the previous payroll system.</p>
          <ul className="mt-6 space-y-3 text-[14px]">
            {["Earnings", "Paid Leave", "Deductions", "Tax", "Reimbursements", "Superannuation"].map((s) => (
              <li key={s} className="border-t border-[#ebecf0] pt-3 dark:border-border">
                <button type="button" className="font-medium text-[#0052cc] dark:text-primary">
                  + {s}
                </button>
              </li>
            ))}
          </ul>
        </XeroPanel>
      ) : null}
      {tab === "files" ? (
        <XeroPanel className="p-8 text-center text-[14px] text-[#6b7785]">No files uploaded for this employee.</XeroPanel>
      ) : null}
      {tab === "notes" ? (
        <XeroPanel className="p-8 text-center text-[14px] text-[#6b7785]">No notes yet.</XeroPanel>
      ) : null}

      <details className="mt-6 rounded-lg border border-[#dfe1e6] bg-white dark:border-border dark:bg-surface">
        <summary className="cursor-pointer px-4 py-3 text-[14px] font-medium">History</summary>
        <p className="border-t border-[#ebecf0] px-4 py-3 text-[13px] text-[#6b7785] dark:border-border">
          Created {employee.createdAt.slice(0, 10)} · Updated {employee.updatedAt.slice(0, 10)} · Status {employee.status}
          {profile ? ` · Tax ${profile.taxDeclarationStatus} · Bank ${profile.bankStatus} · Super ${profile.superStatus}` : ""}
        </p>
      </details>
    </EmployeeProfileShell>
  );
}
