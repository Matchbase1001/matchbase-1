import type { Metadata } from "next";
import Link from "next/link";
import { Info, MoreVertical } from "lucide-react";
import { requireEmployer } from "@/server/auth/session";
import { loadOrgWorkforce } from "@/server/queries/workplace";
import { TimesheetEmployerActions } from "@/components/workforce/actions";
import { CreateTimesheetButton } from "@/components/payroll/create-timesheet-dialog";
import { TimesheetBulkApprove } from "@/components/payroll/timesheet-bulk-approve";
import { TimesheetReviewFilters } from "@/components/payroll/timesheet-review-filters";
import {
  formatHours,
  periodLabel,
  timesheetFilter,
  timesheetHours,
  type TimesheetFilter,
} from "@/lib/payroll/display";
import { weekMondayDate } from "@/lib/payroll/timesheet-week";
import {
  XeroFilterPill,
  XeroPageHeader,
  XeroPanel,
  XeroStatusPill,
} from "@/components/payroll/payroll-chrome";
import { AttendanceExceptionStrip } from "@/components/workforce/attendance-exception-strip";
import { buildAttendanceExceptions } from "@/lib/workforce/attendance";
import {
  buildTimesheetReviewHref,
  compactVarianceSignal,
  isBulkApproveEligible,
  parseTimesheetReviewQuery,
  resolveScheduleContext,
  timesheetMatchesFilters,
  timesheetReviewFlags,
} from "@/lib/workforce/timesheet-review";
import {
  employerPayrollEmployeeHref,
  employerScheduleHref,
  employerTimesheetsHref,
} from "@/lib/workforce/workplace-hrefs";

export const metadata: Metadata = { title: "Timesheets · Payroll" };

const FILTERS: { id: TimesheetFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "pending", label: "Pending Approval" },
  { id: "draft", label: "Draft" },
  { id: "approved", label: "Approved" },
  { id: "declined", label: "Declined" },
  { id: "missing", label: "Missing" },
  { id: "processed", label: "Processed" },
];

function formatRangeLabel(fromIso: string, toIso: string): string {
  const a = new Date(`${fromIso.slice(0, 10)}T12:00:00`);
  const b = new Date(`${toIso.slice(0, 10)}T12:00:00`);
  const left = a.toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short" });
  const right = b.toLocaleDateString("en-AU", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  return `${left} – ${right}`;
}

export default async function PayrollTimesheetsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await requireEmployer("timesheets:approve");
  const sp = await searchParams;
  const query = parseTimesheetReviewQuery(sp);
  const workforce = await loadOrgWorkforce(ctx.org.id);
  const tz = ctx.org.settings.timezone || "Australia/Sydney";
  const employees = workforce.employees.filter((e) => e.status !== "ended");
  const allRows = workforce.timesheets;

  const filteredRows = allRows.filter((t) => timesheetMatchesFilters(t, { ...query, status: "all" }, tz));

  const attendanceExceptions = buildAttendanceExceptions({
    orgId: ctx.org.id,
    employees: employees.map((e) => ({ id: e.id, fullName: e.fullName, orgId: e.orgId })),
    events: workforce.attendanceEvents,
    corrections: workforce.attendanceCorrections,
    assignments: workforce.shiftAssignments,
    timesheets: filteredRows,
  });

  const missingExceptions = attendanceExceptions.filter((ex) => {
    if (ex.kind !== "missing_punch" && ex.kind !== "open_clock" && ex.kind !== "pending_correction") {
      return false;
    }
    if (query.employeeId && ex.employeeId !== query.employeeId) return false;
    return true;
  });

  const pendingCorrections = workforce.attendanceCorrections.filter((c) => c.status === "pending");

  const counts = FILTERS.reduce(
    (acc, f) => {
      if (f.id === "all") acc[f.id] = filteredRows.length;
      else if (f.id === "missing") acc[f.id] = missingExceptions.length;
      else acc[f.id] = filteredRows.filter((t) => timesheetFilter(t) === f.id).length;
      return acc;
    },
    {} as Record<TimesheetFilter, number>,
  );

  const visible =
    query.status === "missing"
      ? []
      : filteredRows
          .filter((t) => (query.status === "all" ? true : timesheetFilter(t) === query.status))
          .sort((a, b) => b.startsAt.localeCompare(a.startsAt));

  const reviewMeta = visible.map((t) => {
    const { assignment, comparison } = resolveScheduleContext(
      t,
      workforce.shiftAssignments,
      workforce.shiftDemands,
    );
    const pendingCorrection = pendingCorrections.some(
      (c) =>
        c.employeeId === t.employeeId &&
        (!c.relatedTimesheetId || c.relatedTimesheetId === t.id),
    );
    const flags = timesheetReviewFlags({ timesheet: t, comparison, pendingCorrection });
    const bulkEligible = isBulkApproveEligible({ timesheet: t, comparison, pendingCorrection });
    return { t, assignment, comparison, flags, bulkEligible };
  });

  const bulkIds = reviewMeta.filter((r) => r.bulkEligible).map((r) => r.t.id);

  const sortedStarts = [...filteredRows].map((t) => t.startsAt).sort();
  const sortedEnds = [...filteredRows].map((t) => t.endsAt).sort();
  const rangeStart =
    query.from ??
    sortedStarts[0]?.slice(0, 10) ??
    new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
  const rangeEnd =
    query.to ?? sortedEnds[sortedEnds.length - 1]?.slice(0, 10) ?? new Date().toISOString().slice(0, 10);

  const workplaces = [...new Set(allRows.map((t) => t.workplaceLabel).filter(Boolean))].sort();
  const roles = [...new Set(allRows.map((t) => t.roleTitle).filter(Boolean))].sort();

  return (
    <>
      <XeroPageHeader
        title="Timesheets"
        actions={
          <CreateTimesheetButton
            employees={employees.map((e) => ({ id: e.id, name: e.fullName }))}
            timeZone={tz}
          />
        }
      />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#dfe1e6] bg-[#f4f5f7] px-4 py-2.5 text-[13px] text-[#42526e] dark:border-border dark:bg-surface-subtle dark:text-muted-foreground">
        <p>
          Timesheets bridge schedule and payroll. Planned shifts ≠ worked punches ≠ approved pay.
        </p>
      </div>

      <AttendanceExceptionStrip exceptions={attendanceExceptions} />

      <XeroPanel className="mb-4">
        <div className="grid grid-cols-2 divide-x divide-[#dfe1e6] sm:grid-cols-4 dark:divide-border">
          <div className="px-5 py-4">
            <p className="text-[13px] text-[#6b7785]">Date range</p>
            <p className="mt-1 inline-flex items-center gap-1.5 text-[15px] font-medium text-[#172b4d] dark:text-foreground">
              {formatRangeLabel(rangeStart, rangeEnd)}
              <Info className="size-3.5 text-[#6b7785]" aria-hidden />
            </p>
          </div>
          <div className="px-5 py-4">
            <p className="text-[13px] text-[#6b7785]">Pending Approval</p>
            <p className="mt-1 text-[28px] leading-none font-semibold text-[#172b4d] tabular-nums dark:text-foreground">
              {counts.pending}
            </p>
          </div>
          <div className="px-5 py-4">
            <p className="text-[13px] text-[#6b7785]">Draft</p>
            <p className="mt-1 text-[28px] leading-none font-semibold text-[#172b4d] tabular-nums dark:text-foreground">
              {counts.draft}
            </p>
          </div>
          <div className="px-5 py-4">
            <p className="text-[13px] text-[#6b7785]">Declined</p>
            <p className="mt-1 text-[28px] leading-none font-semibold text-[#172b4d] tabular-nums dark:text-foreground">
              {counts.declined}
            </p>
          </div>
        </div>
      </XeroPanel>

      <TimesheetReviewFilters
        query={query}
        workplaces={workplaces}
        roles={roles}
        employees={employees.map((e) => ({ id: e.id, name: e.fullName }))}
      />

      <div className="mb-3 flex flex-wrap items-center gap-2">
        {FILTERS.map((f) => (
          <XeroFilterPill
            key={f.id}
            href={buildTimesheetReviewHref("/employer/payroll/timesheets", query, { status: f.id })}
            active={query.status === f.id}
          >
            {f.id === "all" ? f.label : `${f.label} (${counts[f.id]})`}
          </XeroFilterPill>
        ))}
      </div>

      {bulkIds.length > 0 && query.status !== "missing" ? (
        <div className="mb-3">
          <TimesheetBulkApprove timesheetIds={bulkIds} canApprove />
        </div>
      ) : null}

      <XeroPanel>
        {query.status === "missing" ? (
          missingExceptions.length === 0 ? (
            <p className="px-4 py-10 text-center text-[15px] text-[#6b7785]">
              No missing punches, open clocks, or pending corrections for the selected filters.
            </p>
          ) : (
            <ul className="divide-y divide-[#ebecf0] dark:divide-border">
              {missingExceptions.map((ex) => (
                <li
                  key={`${ex.kind}-${ex.employeeId}-${ex.assignmentId ?? ex.correctionId ?? ex.detail}`}
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={employerTimesheetsHref({ employeeId: ex.employeeId })}
                        className="text-[15px] font-semibold text-[#172b4d] hover:text-[#0052cc] dark:text-foreground"
                      >
                        {ex.employeeName}
                      </Link>
                      <XeroStatusPill>
                        {ex.kind === "missing_punch"
                          ? "Missing punch"
                          : ex.kind === "open_clock"
                            ? "Open clock"
                            : "Pending correction"}
                      </XeroStatusPill>
                    </div>
                    <p className="mt-0.5 text-[14px] text-[#6b7785]">{ex.detail}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <Link
                      href={employerPayrollEmployeeHref(ex.employeeId)}
                      className="text-[13px] font-medium text-[#0052cc] hover:underline"
                    >
                      Employee
                    </Link>
                    {ex.href ? (
                      <Link href={ex.href} className="text-[14px] font-medium text-[#0052cc] hover:underline">
                        Open
                      </Link>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )
        ) : !reviewMeta.length ? (
          <div className="px-4 py-10 text-center">
            <p className="text-[15px] font-medium text-[#172b4d] dark:text-foreground">
              No timesheets match these filters
            </p>
            <p className="mt-1 text-[14px] text-[#6b7785]">
              Adjust the period or filters, or create a timesheet for an employee.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-[#ebecf0] dark:divide-border">
            {reviewMeta.map(({ t, assignment, comparison, flags, bulkEligible }) => {
              const emp =
                employees.find((e) => e.id === t.employeeId) ??
                workforce.employees.find((e) => e.id === t.employeeId);
              const bucket = timesheetFilter(t);
              const statusLabel =
                bucket === "processed"
                  ? "Processed"
                  : bucket === "pending"
                    ? "Pending approval"
                    : bucket === "declined"
                      ? "Returned"
                      : t.status === "approved"
                        ? "Approved"
                        : "Draft";
              const week = weekMondayDate(t.startsAt, t.timezone || tz);
              const href = employerTimesheetsHref({ employeeId: t.employeeId, week, timesheetId: t.id });
              const variance = compactVarianceSignal(comparison);
              const shiftHref =
                t.shiftId || assignment
                  ? employerScheduleHref({
                      shiftId: t.shiftId ?? assignment?.shiftId,
                      assignmentId: assignment?.id,
                      employeeId: t.employeeId,
                      week,
                    })
                  : undefined;

              return (
                <li
                  key={t.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 hover:bg-[#fafbfc] dark:hover:bg-surface-subtle"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={href}
                        className="text-[15px] font-semibold text-[#172b4d] hover:text-[#0052cc] dark:text-foreground dark:hover:text-primary"
                      >
                        {emp?.fullName ?? t.employeeId}
                      </Link>
                      <XeroStatusPill>{statusLabel}</XeroStatusPill>
                      {t.source === "roster" ? <XeroStatusPill>From roster</XeroStatusPill> : null}
                      {bulkEligible ? <XeroStatusPill>Clean</XeroStatusPill> : null}
                      {flags.slice(0, 2).map((f) => (
                        <XeroStatusPill key={f}>
                          {f === "schedule_variance"
                            ? "Variance"
                            : f === "needs_re_review"
                              ? "Re-review"
                              : f === "pending_correction"
                                ? "Correction"
                                : f === "unrostered"
                                  ? "Unrostered"
                                  : "Returned"}
                        </XeroStatusPill>
                      ))}
                    </div>
                    <p className="mt-0.5 text-[14px] text-[#172b4d] dark:text-foreground">
                      <Link href={href} className="hover:underline">
                        {periodLabel(t.startsAt, t.endsAt)}
                      </Link>
                      {variance ? (
                        <span className="ml-2 text-[13px] text-[#6b7785]">{variance}</span>
                      ) : null}
                    </p>
                    <p className="text-[13px] text-[#6b7785]">
                      {t.workplaceLabel} · {t.roleTitle}
                      {t.lastApprovalSnapshot ? " · Prior approval revoked" : ""}
                      {` · Updated ${t.updatedAt.slice(0, 10)}`}
                    </p>
                    <div className="mt-1 flex flex-wrap gap-3 text-[12px]">
                      <Link
                        href={employerPayrollEmployeeHref(t.employeeId)}
                        className="font-medium text-[#0052cc] hover:underline"
                      >
                        Employee
                      </Link>
                      {shiftHref ? (
                        <Link href={shiftHref} className="font-medium text-[#0052cc] hover:underline">
                          Shift
                        </Link>
                      ) : null}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <Link
                      href={href}
                      className="text-[15px] font-medium text-[#172b4d] tabular-nums dark:text-foreground"
                    >
                      {formatHours(timesheetHours(t))}
                    </Link>
                    {/* Exceptions get inline review; clean submitted also keep one-tap approve. */}
                    <TimesheetEmployerActions timesheetId={t.id} status={t.status} />
                    <Link
                      href={href}
                      className="rounded p-1 text-[#6b7785] hover:bg-[#ebecf0]"
                      aria-label="Open timesheet"
                    >
                      <MoreVertical className="size-5" />
                    </Link>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </XeroPanel>
    </>
  );
}
