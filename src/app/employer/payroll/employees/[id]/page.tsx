import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AuthorizationError, requireEmployer } from "@/server/auth/session";
import { payrollWorkspace } from "@/server/payroll/live-workspace";
import type { DemoState } from "@/server/demo/state";
import { aud, nextPaymentDate, payFrequencyLabel, safeDateLabel } from "@/lib/payroll/display";
import { maskTfn } from "@/lib/payroll/tfn";
import { leaveBalanceView } from "@/lib/workforce/leave-balance";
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
import { PayslipDownloadPanel } from "@/components/payroll/payslip-download";
import { XeroPanel } from "@/components/payroll/payroll-chrome";
import {
  canViewEmployeeTab,
  EMPLOYEE_TABS,
  isEmployeeTabId,
  type EmployeeTabId,
} from "@/lib/payroll/employee-tabs";

export const metadata: Metadata = { title: "Employee · Payroll" };

function safeWeekHours(employeeId: string, timezone: string, state: DemoState) {
  try {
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
  if (!ctx.can("employees:view") && !ctx.can("payroll:view")) {
    throw new AuthorizationError("Your access doesn't include viewing employees.");
  }

  const { id } = await params;
  const { tab: tabParam } = await searchParams;
  const requested: EmployeeTabId = isEmployeeTabId(tabParam) ? tabParam : "details";
  const tab: EmployeeTabId = canViewEmployeeTab(ctx.can, requested) ? requested : "details";
  if (!canViewEmployeeTab(ctx.can, tab)) {
    throw new AuthorizationError("Your access doesn't include this employee section.");
  }

  const state = await payrollWorkspace(ctx.org, ctx.user);
  const employee = (state.employees ?? []).find((e) => e.id === id && e.orgId === ctx.org.id);
  if (!employee) notFound();
  const { loadManageWorkspace } = await import("@/server/queries/manage-workspace");
  const { payrollEmployeesForScope } = await import("@/lib/workforce/manage-workspace");
  const manage = await loadManageWorkspace(ctx.org);
  if (!payrollEmployeesForScope([employee], manage.payrollScope, manage.workplace?.id).length) notFound();

  const canPayroll = ctx.can("payroll:view") || ctx.can("payroll:manage_data");
  const leave = employee.leave ?? [];
  // Do not load payroll profile / payslips into the page when the actor lacks payroll:view.
  const profile = canPayroll
    ? (state.payrollProfiles ?? []).find((p) => p.employeeId === employee.id)
    : undefined;
  const schedules = canPayroll ? (state.paySchedules ?? []).filter((s) => s.orgId === ctx.org.id) : [];
  const schedule = schedules.find((s) => s.id === profile?.payScheduleId);
  const runs = canPayroll ? (state.payRuns ?? []).filter((r) => r.orgId === ctx.org.id) : [];
  const slips = canPayroll
    ? (state.payslips ?? []).filter((p) => p.orgId === ctx.org.id && p.employeeId === employee.id)
    : [];
  const peers = (state.employees ?? [])
    .filter((e) => e.orgId === ctx.org.id)
    .map((e) => ({ id: e.id, name: e.fullName }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const tz = ctx.org.settings?.timezone || "Australia/Sydney";
  const hours = canPayroll ? safeWeekHours(employee.id, tz, state) : { ordinary: 0, saturday: 0, sunday: 0 };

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
    openingBalancesStartDate: canPayroll ? employee.openingBalancesStartDate : undefined,
    inviteToSelfService: employee.inviteToSelfService,
    emergencyContact: employee.emergencyContact,
  };

  const profileProp = profile
    ? {
        classification: profile.classification,
        payScheduleId: profile.payScheduleId,
        incomeType: profile.incomeType,
        engagementType: profile.engagementType,
        employmentBasis: profile.employmentBasis,
        ordinaryEarningsRate: profile.ordinaryEarningsRate,
        employeeGroup: profile.employeeGroup,
        holidayGroup: profile.holidayGroup,
        includeHolidaysInPayslips: profile.includeHolidaysInPayslips,
        canApproveLeave: profile.canApproveLeave,
        canApproveTimesheets: profile.canApproveTimesheets,
        defaultTimesheetApproverId: profile.defaultTimesheetApproverId,
        residencyStatus: profile.residencyStatus,
        tfn: profile.tfn,
        tfnExemptionReason: profile.tfnExemptionReason,
        claimsTaxFreeThreshold: profile.claimsTaxFreeThreshold,
        studyLoans: profile.studyLoans,
        medicareLevy: profile.medicareLevy,
        whmVisa: profile.whmVisa,
        whmCountry: profile.whmCountry,
        taxScaleType: profile.taxScaleType,
        taxDeclarationStatus: profile.taxDeclarationStatus,
        bankStatus: profile.bankStatus,
        bankMasked: profile.bankMasked,
        bankStatementText: profile.bankStatementText,
        bankAccountName: profile.bankAccountName,
        superStatus: profile.superStatus,
        superFundLabel: profile.superFundLabel,
        superMembershipNumber: profile.superMembershipNumber,
      }
    : undefined;

  const nextPayRaw = canPayroll ? nextPaymentDate(schedule, runs) : "—";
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
      visibleTabs={EMPLOYEE_TABS.filter((t) => canViewEmployeeTab(ctx.can, t.id))}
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
          profile={canPayroll ? profileProp : undefined}
          schedules={schedules.map((s) => ({ id: s.id, label: payFrequencyLabel(s) }))}
          groups={[...new Set((state.payrollProfiles ?? []).filter((p) => p.orgId === ctx.org.id).map((p) => p.employeeGroup).filter((group): group is string => !!group))].sort((a, b) => a.localeCompare(b))}
          approvers={peers.filter((person) => person.id !== employee.id)}
        />
      ) : null}
      {tab === "taxes" && canPayroll ? <TaxesTabForm employeeId={employee.id} profile={profileProp} startDate={employee.startDate || ""} /> : null}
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
            hours: l.hours,
          }))}
          canApprove={ctx.can("roster:edit") || ctx.can("requests:approve")}
          balances={leaveBalanceView(employee)}
          ordinaryHoursPerWeek={profile?.payTemplate?.earnings.find((line) => line.hoursPerWeek > 0)?.hoursPerWeek}
        />
      ) : null}
      {tab === "bank" && canPayroll ? (
        <BankTabForm employeeId={employee.id} profile={profileProp} employeeName={employee.fullName} />
      ) : null}
      {tab === "payslips" && canPayroll ? (
        <XeroPanel>
          <PayslipDownloadPanel
            employeeId={employee.id}
            slips={slips.map((s) => {
              const run = runs.find((r) => r.id === s.payRunId);
              return {
                id: s.id,
                periodLabel: run ? `${run.periodStartsAt.slice(0, 10)} – ${run.periodEndsAt.slice(0, 10)}` : s.payRunId,
                payDate: safeDateLabel(run?.payDate ?? s.createdAt),
                netCents: s.netCents,
              };
            })}
          />
        </XeroPanel>
      ) : null}
      {tab === "pay-template" && canPayroll ? (
        <PayTemplateTab
          employeeId={employee.id}
          ordinaryRate={profile?.ordinaryEarningsRate ?? "Part Time"}
          superFundLabel={profile?.superFundLabel}
          ordinaryHours={hours.ordinary}
          saturdayHours={hours.saturday}
          sundayHours={hours.sunday}
          savedTemplate={profile?.payTemplate}
        />
      ) : null}
      {tab === "opening-balances" && canPayroll ? (
        <OpeningBalancesTab
          employeeId={employee.id}
          firstName={employee.fullName.split(" ")[0] ?? employee.fullName}
          startDate={employee.openingBalancesStartDate || employee.startDate || new Date().toISOString().slice(0, 10)}
        />
      ) : null}
      {tab === "files" && canPayroll ? (
        <FilesTabPanel employeeId={employee.id} files={employee.payrollFiles ?? []} />
      ) : null}
      {tab === "notes" && canPayroll ? (
        <NotesTabPanel employeeId={employee.id} notes={employee.payrollNotes ?? []} />
      ) : null}

      <details className="mt-6 rounded-lg border border-[#dfe1e6] bg-white dark:border-border dark:bg-surface">
        <summary className="cursor-pointer px-4 py-3 text-[14px] font-medium">History</summary>
        <p className="border-t border-[#ebecf0] px-4 py-3 text-[13px] text-[#6b7785] dark:border-border">
          Created {safeDateLabel(employee.createdAt)} · Updated {safeDateLabel(employee.updatedAt)} · Status {employee.status}
          {canPayroll && profile
            ? ` · ${profile.taxDeclarationStatus === "missing" ? "Tax declaration missing" : profile.tfn ? `TFN ${maskTfn(profile.tfn)}` : "TFN exemption recorded"} · Bank ${profile.bankStatus} · Super ${profile.superStatus}`
            : ""}
        </p>
      </details>
    </EmployeeProfileShell>
  );
}
