import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireEmployer } from "@/server/auth/session";
import { db } from "@/server/demo/store";
import { wf } from "@/server/services/workforce";
import { timesheetFilter } from "@/lib/payroll/display";
import { buildWeekGrid, weekMondayDate } from "@/lib/payroll/timesheet-week";
import { TimesheetWeekView } from "@/components/payroll/timesheet-week-view";
import { PayrollMenuDropdown } from "@/components/payroll/payroll-chrome";

export const metadata: Metadata = { title: "Timesheet · Payroll" };

export default async function EmployeeTimesheetWeekPage({
  params,
  searchParams,
}: {
  params: Promise<{ employeeId: string }>;
  searchParams: Promise<{ week?: string }>;
}) {
  const ctx = await requireEmployer("timesheets:approve");
  const { employeeId } = await params;
  const { week: weekParam } = await searchParams;
  const state = wf(db());
  const employee = (state.employees ?? []).find((e) => e.id === employeeId && e.orgId === ctx.org.id);
  if (!employee) notFound();

  const tz = ctx.org.settings.timezone || "Australia/Sydney";
  const entries = (state.timesheets ?? [])
    .filter((t) => t.orgId === ctx.org.id && t.employeeId === employee.id && t.status !== "returned")
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));

  const monday =
    weekParam && /^\d{4}-\d{2}-\d{2}$/.test(weekParam)
      ? weekParam
      : entries[0]
        ? weekMondayDate(entries[0].startsAt, entries[0].timezone || tz)
        : weekMondayDate(new Date().toISOString(), tz);

  const grid = buildWeekGrid(entries, monday, tz);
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
  const approver = approved?.approvedBy ? state.users.find((u) => u.id === approved.approvedBy) : undefined;
  const approvedLine =
    approved && approver
      ? `Approved ${approved.updatedAt.slice(0, 10)} by ${approver.name}`
      : approved
        ? `Approved ${approved.updatedAt.slice(0, 10)}`
        : anyApproved && weekEntries.some((t) => t.source === "roster")
          ? "Hours from confirmed roster"
          : undefined;

  // Week switcher: distinct Mondays that have (or could show) data
  const mondays = [...new Set(entries.map((t) => weekMondayDate(t.startsAt, t.timezone || tz)))].sort();
  if (!mondays.includes(monday)) mondays.unshift(monday);

  return (
    <div>
      <div className="mb-3">
        <PayrollMenuDropdown />
      </div>
      {mondays.length > 1 ? (
        <div className="mb-4 flex flex-wrap gap-2">
          {mondays.map((m) => (
            <a
              key={m}
              href={`/employer/payroll/timesheets/${employee.id}?week=${m}`}
              className={`rounded-md border px-3 py-1 text-[13px] font-medium ${m === monday ? "border-[#0052cc] text-[#0052cc] dark:border-primary dark:text-primary" : "border-[#dfe1e6] text-[#42526e] dark:border-border dark:text-muted-foreground"}`}
            >
              Week of {m}
            </a>
          ))}
        </div>
      ) : null}
      <TimesheetWeekView
        employeeId={employee.id}
        employeeName={employee.fullName}
        statusLabel={statusLabel === "Empty" ? "Draft" : statusLabel}
        approvedLine={approvedLine}
        grid={grid}
        readOnly={anyProcessed}
      />
    </div>
  );
}
