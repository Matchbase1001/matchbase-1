import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AuthorizationError, requireEmployer } from "@/server/auth/session";
import { db } from "@/server/demo/store";
import { loadOrgWorkforce } from "@/server/queries/workplace";
import { timesheetFilter } from "@/lib/payroll/display";
import { buildWeekGrid, weekMondayDate } from "@/lib/payroll/timesheet-week";
import { TimesheetWeekView } from "@/components/payroll/timesheet-week-view";
import { PayrollMenuDropdown, XeroPanel, XeroStatusPill } from "@/components/payroll/payroll-chrome";
import {
  TimesheetReviewEntryCard,
  buildShiftHref,
} from "@/components/payroll/timesheet-review-detail";
import {
  resolveScheduleContext,
  timesheetReviewFlags,
} from "@/lib/workforce/timesheet-review";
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
  searchParams: Promise<{ week?: string; timesheetId?: string; from?: string }>;
}) {
  const ctx = await requireEmployer();
  if (!ctx.can("timesheets:create") && !ctx.can("timesheets:approve")) {
    throw new AuthorizationError(`Your access (${ctx.access.label}) doesn't include timesheet access.`);
  }
  const { employeeId } = await params;
  const { week: weekParam, timesheetId: focusId, from } = await searchParams;
  const workforce = await loadOrgWorkforce(ctx.org.id);
  const employee = workforce.employees.find((e) => e.id === employeeId);
  if (!employee) notFound();

  const users = db().users ?? [];
  const userName = (id?: string) => (id ? users.find((u) => u.id === id)?.name : undefined);

  const tz = ctx.org.settings.timezone || "Australia/Sydney";
  const entries = workforce.timesheets
    .filter((t) => t.employeeId === employee.id && t.status !== "returned")
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const returnedEntries = workforce.timesheets
    .filter((t) => t.employeeId === employee.id && t.status === "returned")
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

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
  const approver = approved?.approvedBy ? userName(approved.approvedBy) : undefined;
  const approvedLine =
    approved && approver
      ? `Approved ${approved.updatedAt.slice(0, 10)} by ${approver}`
      : approved
        ? `Approved ${approved.updatedAt.slice(0, 10)}`
        : anyApproved && weekEntries.some((t) => t.source === "roster")
          ? "Hours from confirmed roster"
          : undefined;

  const mondays = [...new Set(entries.map((t) => weekMondayDate(t.startsAt, t.timezone || tz)))].sort();
  if (!mondays.includes(monday)) mondays.unshift(monday);

  const reviewEntries = [...weekEntries, ...returnedEntries.filter((t) => {
    const m = weekMondayDate(t.startsAt, t.timezone || tz);
    return m === monday;
  })].sort((a, b) => {
    if (focusId) {
      const af = a.id === focusId ? 0 : 1;
      const bf = b.id === focusId ? 0 : 1;
      if (af !== bf) return af - bf;
    }
    return a.startsAt.localeCompare(b.startsAt);
  });

  const employeeCorrections = workforce.attendanceCorrections.filter((c) => c.employeeId === employee.id);

  return (
    <div>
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
                  ? "border-[#0052cc] text-[#0052cc] dark:border-primary dark:text-primary"
                  : "border-[#dfe1e6] text-[#42526e] dark:border-border dark:text-muted-foreground"
              }`}
            >
              Week of {m}
            </Link>
          ))}
        </div>
      ) : null}

      <XeroPanel className="mb-4">
        <div className="border-b border-[#ebecf0] px-4 py-3 dark:border-border">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[16px] font-semibold text-[#172b4d] dark:text-foreground">
              Schedule vs actual
            </h2>
            <XeroStatusPill>{statusLabel === "Empty" ? "No entries" : statusLabel}</XeroStatusPill>
          </div>
          <p className="mt-1 text-[13px] text-[#6b7785]">
            Compare rostered times to payable hours for {employee.fullName}. Exceptions need individual
            review before approval.
          </p>
        </div>
        {!reviewEntries.length ? (
          <p className="px-4 py-8 text-center text-[14px] text-[#6b7785]">
            No timesheet entries for this week. Create a timesheet or confirm rostered shifts first.
          </p>
        ) : (
          reviewEntries.map((t) => {
            const { assignment, shift, comparison } = resolveScheduleContext(
              t,
              workforce.shiftAssignments,
              workforce.shiftDemands,
            );
            const relatedCorrections = employeeCorrections.filter(
              (c) =>
                c.relatedTimesheetId === t.id ||
                (!c.relatedTimesheetId &&
                  ((c.proposedStartsAt &&
                    c.proposedStartsAt.slice(0, 10) === t.startsAt.slice(0, 10)) ||
                    c.createdAt.slice(0, 10) === t.startsAt.slice(0, 10))),
            );
            const pendingCorrection = relatedCorrections.some((c) => c.status === "pending");
            const flags = timesheetReviewFlags({ timesheet: t, comparison, pendingCorrection });
            const correctionReviewers: Record<string, string | undefined> = {};
            for (const c of relatedCorrections) {
              if (c.reviewedBy) correctionReviewers[c.reviewedBy] = userName(c.reviewedBy);
            }
            return (
              <TimesheetReviewEntryCard
                key={t.id}
                timesheet={t}
                comparison={comparison}
                corrections={relatedCorrections}
                flags={flags}
                names={{
                  approvedBy: userName(t.approvedBy),
                  snapshotApprovedBy: userName(t.lastApprovalSnapshot?.approvedBy),
                  correctionReviewers,
                }}
                timeZone={tz}
                shiftHref={buildShiftHref({
                  shiftId: t.shiftId ?? assignment?.shiftId ?? shift?.id,
                  assignmentId: assignment?.id,
                  employeeId: employee.id,
                  week: monday,
                })}
              />
            );
          })
        )}
      </XeroPanel>

      {employeeCorrections.filter((c) => !reviewEntries.some((t) => t.id === c.relatedTimesheetId)).length >
      0 ? (
        <XeroPanel className="mb-4">
          <div className="border-b border-[#ebecf0] px-4 py-3 dark:border-border">
            <h2 className="text-[15px] font-semibold text-[#172b4d] dark:text-foreground">
              Other corrections
            </h2>
          </div>
          <ul className="divide-y divide-[#ebecf0] dark:divide-border">
            {employeeCorrections
              .filter((c) => !reviewEntries.some((t) => t.id === c.relatedTimesheetId))
              .map((c) => (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-[14px] font-medium text-[#172b4d] dark:text-foreground">
                        {c.reason || "Correction"}
                      </p>
                      <XeroStatusPill>
                        {c.status === "pending"
                          ? "Pending review"
                          : c.status === "approved"
                            ? "Approved"
                            : "Rejected"}
                      </XeroStatusPill>
                    </div>
                    {c.reviewedBy ? (
                      <p className="mt-0.5 text-[12px] text-[#6b7785]">
                        Reviewed by {userName(c.reviewedBy) ?? c.reviewedBy}
                        {c.updatedAt ? ` · ${c.updatedAt.slice(0, 10)}` : ""}
                      </p>
                    ) : (
                      <p className="mt-0.5 text-[12px] text-[#6b7785]">
                        Requested {c.createdAt.slice(0, 10)}
                      </p>
                    )}
                  </div>
                </li>
              ))}
          </ul>
        </XeroPanel>
      ) : null}

      <TimesheetWeekView
        employeeId={employee.id}
        employeeName={employee.fullName}
        statusLabel={statusLabel === "Empty" ? "Draft" : statusLabel}
        approvedLine={approvedLine}
        grid={grid}
        readOnly={anyProcessed}
        canApprove={ctx.can("timesheets:approve")}
        canOwnerException={ctx.access.isOwner && ctx.can("timesheets:approve")}
      />
    </div>
  );
}
