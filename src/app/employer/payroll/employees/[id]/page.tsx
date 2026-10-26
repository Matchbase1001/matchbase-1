import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AuthorizationError, requireEmployer } from "@/server/auth/session";
import { db } from "@/server/demo/store";
import { wf } from "@/server/services/workforce";
import { aud, nextPaymentDate, payFrequencyLabel, safeDateLabel } from "@/lib/payroll/display";
import { buildWeekGrid, weekMondayDate } from "@/lib/payroll/timesheet-week";
import { EmployeeProfileShell } from "@/components/payroll/employee-profile-shell";
import {
  BankTabForm,
  DetailsTabForm,
  EmploymentTabForm,
  FilesTabPanel,
  LeaveTabPanel,
  NotesTabPanel,
  OpeningBalancesTab,
  PayTemplateTab,
  TaxesTabForm,
} from "@/components/payroll/employee-tab-forms";
import { MoveToCurrentButton } from "@/components/payroll/move-to-current-button";
import { XeroPanel } from "@/components/payroll/payroll-chrome";
import { isEmployeeTabId, type EmployeeTabId } from "@/lib/payroll/employee-tabs";

export const metadata: Metadata = { title: "Employee · Payroll" };

function safeWeekHours(employeeId: string, timezone: string) {
  try {
    const state = wf(db());
    const tz = timezone || "Australia/Sydney";
    const entries = (state.timesheets ?? []).filter((t) => t.employeeId === employeeId && t.status !== "returned");
    const seedIso = entries.find((t) => !Number.isNaN(new Date(t.startsAt).getTime()))?.startsAt ?? new Date().toISOString();
    const monday = weekMondayDate(seedIso, tz);
    const grid = buildWeekGrid(entries, monday, tz);
    return {
      ordinary: grid.rows.find((r) => r.rate === "Ordinary hours" || r.rate === "Part Time")?.total ?? 0,
      saturday: grid.rows.find((r) => r.rate === "Saturday" || r.rate.includes("Saturday"))?.total ?? 0,
      sunday: grid.rows.find((r) => r.rate === "Sunday" || r.rate.includes("Sunday"))?.total ?? 0,
    };
  } catch {
    return { ordinary: 0, saturday: 0, sunday: 0 };
  }
}

export default async function PayrollEmployeeProfilePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const ctx = await requireEmployer();
  if (!ctx.can("payroll:view") && !ctx.can("employees:view")) {
    throw new AuthorizationError("Your access doesn't include viewing employees.");
  }

  const { id } = await params;
  const { tab: tabParam } = await searchParams;
  const tab: EmployeeTabId = isEmployeeTabId(tabParam) ? tabParam : "details";

  const state = wf(db());
  const employee = (state.employees ?? []).find((e) => e.id === id && e.orgId === ctx.org.id);
  if (!employee) notFound();

  const leave = employee.leave ?? [];
  const profile = (state.payrollProfiles ?? []).find((p) => p.employeeId === employee.id);
  const schedules = (state.paySchedules ?? []).filter((s) => s.orgId === ctx.org.id);
  const schedule = schedules.find((s) => s.id === profile?.payScheduleId) ?? schedules[0];
  const runs = (state.payRuns ?? []).filter((r) => r.orgId === ctx.org.id);
  const slips = (state.payslips ?? []).filter((p) => p.orgId === ctx.org.id && p.employeeId === employee.id);
  const peers = (state.employees ?? [])
    .filter((e) => e.orgId === ctx.org.id)
    .map((e) => ({ id: e.id, name: e.fullName }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const tz = ctx.org.settings?.timezone || "Australia/Sydney";
  const hours = safeWeekHours(employee.id, tz);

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
    startDate: employee.startDate || new Date().toISOString().slice(0, 10),
    endDate: employee.endDate,
    status: employee.status,
    terminationReason: employee.terminationReason,
    openingBalancesStartDate: employee.openingBalancesStartDate,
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

  const nextPayRaw = nextPaymentDate(schedule, runs);
  const nextPayDay =
    !nextPayRaw || nextPayRaw === "—" || nextPayRaw.startsWith("Next ")
      ? nextPayRaw
      : safeDateLabel(nextPayRaw, nextPayRaw);

  return (
    <EmployeeProfileShell
      employeeId={employee.id}
      employeeName={employee.fullName}
      nextPayDay={nextPayDay}
      peers={peers}
      tab={tab}
    >
      {employee.status === "onboarding" || employee.status === "pending" ? (
        <div className="mb-5">
          <MoveToCurrentButton employeeId={employee.id} employeeName={employee.fullName} />
        </div>
      ) : null}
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
        <LeaveTabPanel
          employeeId={employee.id}
          employeeName={employee.fullName}
          leave={leave.map((l) => ({
            id: l.id,
            kind: l.kind,
            status: l.status,
            startsAt: l.startsAt,
            endsAt: l.endsAt,
          }))}
          canApprove={ctx.can("roster:edit")}
        />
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
                      <td className="px-3 py-2.5">{safeDateLabel(run?.payDate ?? s.createdAt)}</td>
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
          employeeId={employee.id}
          ordinaryRate={profile?.ordinaryEarningsRate ?? "Part Time"}
          superFundLabel={profile?.superFundLabel}
          ordinaryHours={hours.ordinary}
          saturdayHours={hours.saturday}
          sundayHours={hours.sunday}
        />
      ) : null}
      {tab === "opening-balances" ? (
        <OpeningBalancesTab
          employeeId={employee.id}
          firstName={employee.fullName.split(" ")[0] ?? employee.fullName}
          startDate={employee.openingBalancesStartDate || employee.startDate || new Date().toISOString().slice(0, 10)}
        />
      ) : null}
      {tab === "files" ? <FilesTabPanel employeeId={employee.id} files={employee.payrollFiles ?? []} /> : null}
      {tab === "notes" ? <NotesTabPanel employeeId={employee.id} notes={employee.payrollNotes ?? []} /> : null}

      <details className="mt-6 rounded-lg border border-[#dfe1e6] bg-white dark:border-border dark:bg-surface">
        <summary className="cursor-pointer px-4 py-3 text-[14px] font-medium">History</summary>
        <p className="border-t border-[#ebecf0] px-4 py-3 text-[13px] text-[#6b7785] dark:border-border">
          Created {safeDateLabel(employee.createdAt)} · Updated {safeDateLabel(employee.updatedAt)} · Status {employee.status}
          {profile ? ` · Tax ${profile.taxDeclarationStatus} · Bank ${profile.bankStatus} · Super ${profile.superStatus}` : ""}
        </p>
      </details>
    </EmployeeProfileShell>
  );
}
