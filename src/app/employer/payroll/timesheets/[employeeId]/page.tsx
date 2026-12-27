import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AuthorizationError, requireEmployer } from "@/server/auth/session";
import { payrollWorkspace } from "@/server/payroll/live-workspace";
import { photoSrcForEmployee } from "@/server/queries/employee-photos";
import { loadOrgWorkforce } from "@/server/queries/workplace";
import { timesheetFilter } from "@/lib/payroll/display";
import { buildWeekGrid, weekDates, weekMondayDate, weekRangeHeading } from "@/lib/payroll/timesheet-week";
import { TimesheetWeekView } from "@/components/payroll/timesheet-week-view";
import { PayrollMenuDropdown } from "@/components/payroll/payroll-chrome";
import {
  employerPayrollEmployeeHref,
  employerTimesheetsHref,
} from "@/lib/workforce/workplace-hrefs";

export const metadata: Metadata = { title: "Timesheet · Payroll" };

export default async function EmployeeTimesheetWeekPage({
  params,
  searchParams,
}: {
  params: Promise<{ employeeId: string }>;
  searchParams: Promise<{ week?: string; from?: string }>;
}) {
  const ctx = await requireEmployer();
  if (!ctx.can("timesheets:create") && !ctx.can("timesheets:approve")) {
    throw new AuthorizationError(`Your access (${ctx.access.label}) doesn't include timesheet access.`);
  }
  const { employeeId } = await params;
  const { week: weekParam, from } = await searchParams;
  const workforce = await loadOrgWorkforce(ctx.org.id);
  const employee = workforce.employees.find((e) => e.id === employeeId);
  if (!employee) notFound();

  const payroll = await payrollWorkspace(ctx.org, ctx.user);
  const users = payroll.users ?? [];
  const userName = (id?: string) => (id ? users.find((u) => u.id === id)?.name : undefined);

  const tz = ctx.org.settings.timezone || "Australia/Sydney";
  const entries = workforce.timesheets
    .filter((t) => t.employeeId === employee.id && t.status !== "returned")
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));

  const monday =
    weekParam && /^\d{4}-\d{2}-\d{2}$/.test(weekParam)
      ? weekParam
      : entries[0]
        ? weekMondayDate(entries[0].startsAt, entries[0].timezone || tz)
        : weekMondayDate(new Date().toISOString(), tz);

  const grid = buildWeekGrid(entries, monday, tz, "span");
  const weekEntries = entries.filter((t) => grid.timesheetIds.includes(t.id));
  const anyProcessed = weekEntries.some((t) => timesheetFilter(t) === "processed");
  const anyApproved = weekEntries.some((t) => t.status === "approved" || t.status === "submitted");
  const statusLabel = !weekEntries.length
    ? "Empty"
    : anyProcessed
      ? "Processed"
      : weekEntries.every((t) => t.status === "approved")
        ? "Approved"
        : weekEntries.some((t) => t.status === "submitted")
          ? "Pending approval"
          : "Draft";

  const approved = weekEntries.find((t) => t.approvedBy && t.status === "approved");
  const approver = approved?.approvedBy ? userName(approved.approvedBy) : undefined;
  const payrollProfile = payroll.payrollProfiles?.find((p) => p.employeeId === employee.id && p.orgId === ctx.org.id);
  const defaultApprover = payrollProfile?.defaultTimesheetApproverId
    ? workforce.employees.find((person) => person.id === payrollProfile.defaultTimesheetApproverId)?.fullName
    : undefined;
  const approvedLine =
    approved && approver
      ? `Approved ${approved.updatedAt.slice(0, 10)} by ${approver}`
      : approved
        ? `Approved ${approved.updatedAt.slice(0, 10)}`
        : defaultApprover
          ? `Default timesheet approver: ${defaultApprover}`
          : anyApproved && weekEntries.some((t) => t.source === "roster")
            ? "Hours from confirmed roster"
            : undefined;

  const mondays = [...new Set(entries.map((t) => weekMondayDate(t.startsAt, t.timezone || tz)))].sort();
  if (!mondays.includes(monday)) mondays.unshift(monday);

  const photoUrl = await photoSrcForEmployee(employee);
  const weekView = (
    <TimesheetWeekView
      employeeId={employee.id}
      employeeName={employee.fullName}
      photoUrl={photoUrl}
      statusLabel={statusLabel === "Empty" ? "Draft" : statusLabel}
      approvedLine={approvedLine}
      grid={grid}
      readOnly={anyProcessed}
      canApprove={ctx.can("timesheets:approve")}
      canOwnerException={ctx.access.isOwner && ctx.can("timesheets:approve")}
      confirmation={employee.instrumentConfirmation ?? null}
      workplaceIndustryId={ctx.org.settings.workplaceIndustryId ?? null}
      industryLabel={ctx.org.industry}
      unpaidMealMinutes={ctx.org.settings.unpaidMealMinutes ?? null}
    />
  );

  return (
    <div className="-mx-4 bg-[#f4f5f7] px-4 py-4 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8 dark:bg-transparent">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <PayrollMenuDropdown />
        <div className="flex flex-wrap gap-3 text-[13px]">
          {from === "time" ? (
            <Link href="/employer/time/review" className="font-medium text-[#0052cc] hover:underline dark:text-primary">
              Time & attendance
            </Link>
          ) : null}
          <Link
            href={employerTimesheetsHref()}
            className="font-medium text-[#0052cc] hover:underline dark:text-primary"
          >
            All timesheets
          </Link>
          <Link
            href={employerPayrollEmployeeHref(employee.id)}
            className="font-medium text-[#0052cc] hover:underline dark:text-primary"
          >
            Employee profile
          </Link>
        </div>
      </div>

      {mondays.length > 1 ? (
        <div className="mb-4 flex flex-wrap gap-2">
          {mondays.map((m) => (
            <Link
              key={m}
              href={employerTimesheetsHref({ employeeId: employee.id, week: m })}
              className={`rounded-md border px-3 py-1 text-[13px] font-medium ${
                m === monday
                  ? "border-[#0052cc] bg-[#0052cc] text-white"
                  : "border-[#dfe1e6] bg-white text-[#172b4d] dark:border-border dark:bg-surface dark:text-foreground"
              }`}
            >
              {weekRangeHeading(m, weekDates(m)[6]!)}
            </Link>
          ))}
        </div>
      ) : null}

      {weekView}
    </div>
  );
}
