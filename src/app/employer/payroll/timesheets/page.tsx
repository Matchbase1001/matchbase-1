import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Info, MoreVertical } from "lucide-react";
import { requireEmployer } from "@/server/auth/session";
import { dataMode } from "@/server/db";
import { db } from "@/server/demo/store";
import { loadOrgWorkforce } from "@/server/queries/workplace";
import { wf } from "@/server/services/workforce";
import { CreateTimesheetButton } from "@/components/payroll/create-timesheet-dialog";
import { TimesheetReviewFilters } from "@/components/payroll/timesheet-review-filters";
import {
  formatHours,
  safeDateLabel,
  timesheetFilter,
  timesheetHours,
  type TimesheetFilter,
} from "@/lib/payroll/display";
import { addPayRunHref, inPayPeriod, suggestedPayPeriod } from "@/lib/payroll/pay-period";
import { timesheetSpanHours, weekDates, weekMondayDate } from "@/lib/payroll/timesheet-week";
import { zonedParts } from "@/lib/workforce/intervals";
import { PayrollFlowBanner } from "@/components/payroll/payroll-flow-banner";
import { XeroPageHeader, XeroPanel, XeroStatusPill } from "@/components/payroll/payroll-chrome";
import { AttendanceExceptionStrip } from "@/components/workforce/attendance-exception-strip";
import { buildAttendanceExceptions } from "@/lib/workforce/attendance";
import {
  buildTimesheetReviewHref,
  parseTimesheetReviewQuery,
  timesheetMatchesFilters,
} from "@/lib/workforce/timesheet-review";
import { employerPayrollEmployeeHref, employerTimesheetsHref } from "@/lib/workforce/workplace-hrefs";
import type { Timesheet } from "@/lib/domain/workforce";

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

type WeekSheetStatus = "pending" | "draft" | "approved" | "declined" | "processed";

type WeekSheet = {
  key: string;
  employeeId: string;
  name: string;
  monday: string;
  sunday: string;
  hours: number;
  status: WeekSheetStatus;
  edited?: string;
};

const WEEK_STATUS_LABEL: Record<WeekSheetStatus, string> = {
  pending: "Pending approval",
  draft: "Draft",
  approved: "Approved",
  declined: "Declined",
  processed: "Processed",
};

function weekStatusOf(sheets: Timesheet[]): WeekSheetStatus {
  const buckets = sheets.map((t) => timesheetFilter(t));
  if (buckets.includes("pending")) return "pending";
  if (buckets.includes("draft")) return "draft";
  if (buckets.includes("declined")) return "declined";
  if (buckets.includes("approved")) return "approved";
  return "processed";
}

function groupWeekSheets(
  rows: Timesheet[],
  nameFor: (employeeId: string) => string,
  timeZone: string,
): WeekSheet[] {
  const groups = new Map<string, Timesheet[]>();
  for (const t of rows) {
    const monday = weekMondayDate(t.startsAt, t.timezone || timeZone);
    const key = `${monday}\t${t.employeeId}`;
    const list = groups.get(key) ?? [];
    list.push(t);
    groups.set(key, list);
  }
  return [...groups.entries()]
    .map(([key, sheets]) => {
      const monday = key.slice(0, key.indexOf("\t"));
      const sunday = weekDates(monday)[6]!;
      const employeeId = sheets[0]!.employeeId;
      const status = weekStatusOf(sheets);
      const edited = sheets.reduce((latest, t) => (t.updatedAt > latest ? t.updatedAt : latest), "");
      return {
        key,
        employeeId,
        name: nameFor(employeeId),
        monday,
        sunday,
        hours: sheets.reduce((sum, t) => sum + timesheetSpanHours(t), 0),
        status,
        edited: status === "draft" && edited ? edited : undefined,
      };
    })
    .sort((a, b) => b.monday.localeCompare(a.monday) || a.name.localeCompare(b.name));
}

function shiftIso(iso: string, days: number): string {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00`);
  d.setDate(d.getDate() + days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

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
  return `${left.replace(/,/g, "")} – ${right.replace(/,/g, "")}`;
}

function weekCaption(monday: string, sunday: string, edited?: string): string {
  const left = new Date(`${monday}T12:00:00`).toLocaleDateString("en-AU", { weekday: "short", day: "numeric" });
  const right = new Date(`${sunday}T12:00:00`).toLocaleDateString("en-AU", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  const range = `${left.replace(/,/g, "")} – ${right.replace(/,/g, "")}`;
  if (!edited) return range;
  const when = new Date(edited).toLocaleDateString("en-AU", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
  return `${range} · Last edited ${when.replace(/,/g, "")}`;
}

function statusTone(status: WeekSheetStatus): "neutral" | "approved" | "pending" | "declined" {
  if (status === "approved") return "approved";
  if (status === "pending") return "pending";
  if (status === "declined") return "declined";
  return "neutral";
}

export default async function PayrollTimesheetsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await requireEmployer("timesheets:approve");
  const sp = await searchParams;
  const query = parseTimesheetReviewQuery(sp);
  const { loadManageWorkspace } = await import("@/server/queries/manage-workspace");
  const { payrollEmployeesForScope } = await import("@/lib/workforce/manage-workspace");
  const manage = await loadManageWorkspace(ctx.org);
  const workforce = await loadOrgWorkforce(ctx.org.id);
  const tz = manage.workplace?.timezone || ctx.org.settings.timezone || "Australia/Sydney";
  const workspaceFilter = typeof sp.workspace === "string" ? sp.workspace : undefined;
  const scoped = payrollEmployeesForScope(workforce.employees, manage.payrollScope, manage.workplace?.id);
  const employees = (manage.payrollScope === "company" && workspaceFilter
    ? scoped.filter((employee) => !employee.workplaceIds.length || employee.workplaceIds.includes(workspaceFilter))
    : scoped
  ).filter((e) => e.status !== "ended");
  const employeeIds = new Set(employees.map((e) => e.id));
  const allRows = workforce.timesheets.filter((sheet) => employeeIds.has(sheet.employeeId));

  const nameFor = (id: string) =>
    employees.find((e) => e.id === id)?.fullName ??
    workforce.employees.find((e) => e.id === id)?.fullName ??
    "Employee";

  const scopedRows = allRows.filter((t) =>
    timesheetMatchesFilters(t, { ...query, status: "all", from: undefined, to: undefined }, tz),
  );
  const today = zonedParts(new Date().toISOString(), tz).date;
  const earliestSheet = scopedRows
    .map((t) => zonedParts(t.startsAt, t.timezone || tz).date)
    .sort()[0];
  const recentStart = shiftIso(today, -29);
  const oldestShown = shiftIso(today, -89);
  const windowFrom =
    query.from ??
    (earliestSheet && earliestSheet < recentStart && earliestSheet >= oldestShown ? earliestSheet : recentStart);
  const windowTo = query.to ?? today;
  const windowRows = scopedRows.filter((t) => {
    const day = zonedParts(t.startsAt, t.timezone || tz).date;
    return day >= windowFrom && day <= windowTo;
  });
  const allWeeks = groupWeekSheets(scopedRows, nameFor, tz);
  const weeksInWindow = allWeeks.filter((week) => week.sunday >= windowFrom && week.monday <= windowTo);
  const visibleWeeks =
    query.status === "all" || query.status === "missing"
      ? weeksInWindow
      : weeksInWindow.filter((week) => week.status === query.status);

  const spanDays = Math.max(
    1,
    Math.round(
      (new Date(`${windowTo}T12:00:00`).getTime() - new Date(`${windowFrom}T12:00:00`).getTime()) / 86_400_000,
    ) + 1,
  );
  const rangeQuery = { ...query, from: windowFrom, to: windowTo };
  const prevHref = buildTimesheetReviewHref("/employer/payroll/timesheets", rangeQuery, {
    from: shiftIso(windowFrom, -spanDays),
    to: shiftIso(windowTo, -spanDays),
  });
  const nextHref = buildTimesheetReviewHref("/employer/payroll/timesheets", rangeQuery, {
    from: shiftIso(windowFrom, spanDays),
    to: shiftIso(windowTo, spanDays),
  });

  const attendanceExceptions = buildAttendanceExceptions({
    orgId: ctx.org.id,
    employees: employees.map((e) => ({ id: e.id, fullName: e.fullName, orgId: e.orgId })),
    events: workforce.attendanceEvents,
    corrections: workforce.attendanceCorrections,
    assignments: workforce.shiftAssignments,
    timesheets: windowRows,
  });

  const missingExceptions = attendanceExceptions.filter((ex) => {
    if (ex.kind !== "missing_punch" && ex.kind !== "open_clock" && ex.kind !== "pending_correction") {
      return false;
    }
    if (query.employeeId && ex.employeeId !== query.employeeId) return false;
    return true;
  });

  const counts = FILTERS.reduce(
    (acc, f) => {
      if (f.id === "all") acc[f.id] = weeksInWindow.length;
      else if (f.id === "missing") acc[f.id] = missingExceptions.length;
      else acc[f.id] = weeksInWindow.filter((week) => week.status === f.id).length;
      return acc;
    },
    {} as Record<TimesheetFilter, number>,
  );

  const workplaces = [...new Set(allRows.map((t) => t.workplaceLabel).filter(Boolean))].sort();
  const roles = [...new Set(allRows.map((t) => t.roleTitle).filter(Boolean))].sort();

  const demo = dataMode() === "demo" ? wf(db()) : null;
  const schedules = (demo?.paySchedules ?? []).filter((s) => s.orgId === ctx.org.id);
  const payRuns = (demo?.payRuns ?? []).filter((p) => p.orgId === ctx.org.id);
  const schedule = schedules[0];
  const period = suggestedPayPeriod(schedule, payRuns, allRows, tz, today);
  const periodSheets = period ? allRows.filter((t) => inPayPeriod(t, period, tz)) : [];
  const periodWeeks = period ? groupWeekSheets(periodSheets, nameFor, tz) : [];
  const pendingInPeriod = periodWeeks.filter((week) => week.status === "pending").length;
  const pendingOutside = Math.max(0, allWeeks.filter((week) => week.status === "pending").length - pendingInPeriod);
  const readySheets = periodSheets.filter((t) => t.status === "approved" && !t.consumedByPayRunId && !t.reservedByPayRunId);
  const readyHours = readySheets.reduce((sum, t) => sum + timesheetHours(t), 0);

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
      {manage.payrollScope === "company" && (ctx.org.workplaces?.length ?? 0) > 1 ? (
        <div className="mb-3 flex flex-wrap gap-2 text-[13px]">
          <Link href="/employer/payroll/timesheets" className={!workspaceFilter ? "font-medium text-[#0052cc]" : "text-[#6b7785] hover:underline"}>
            All workspaces
          </Link>
          {(ctx.org.workplaces ?? []).map((workplace) => (
            <Link
              key={workplace.id}
              href={`/employer/payroll/timesheets?workspace=${encodeURIComponent(workplace.id)}`}
              className={workspaceFilter === workplace.id ? "font-medium text-[#0052cc]" : "text-[#6b7785] hover:underline"}
            >
              {workplace.label}
            </Link>
          ))}
        </div>
      ) : null}

      <div className="-mx-4 bg-[#f4f5f7] px-4 py-4 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8 dark:bg-transparent">
      <PayrollFlowBanner
        pendingInPeriod={period ? pendingInPeriod : counts.pending}
        pendingOutside={period ? pendingOutside : 0}
        readyCount={readySheets.length}
        readyHours={readyHours}
        periodLabel={period ? `${safeDateLabel(period.start)} – ${safeDateLabel(period.end)}` : undefined}
        payDateLabel={period ? safeDateLabel(period.payDate) : undefined}
        reviewHref={buildTimesheetReviewHref("/employer/payroll/timesheets", rangeQuery, { status: "pending" })}
        usingWeeklyFallback={Boolean(period && !schedule)}
        addHref={period ? addPayRunHref(period, schedule?.id) : undefined}
      />

      <AttendanceExceptionStrip exceptions={attendanceExceptions} />

      <XeroPanel className="mb-4">
        <div className="grid grid-cols-2 divide-[#dfe1e6] sm:grid-cols-[minmax(22rem,1.6fr)_repeat(3,minmax(0,1fr))] sm:divide-x dark:divide-border">
          <div className="px-4 py-4">
            <p className="text-[13px] text-[#6b7785]">Date range</p>
            <div className="mt-1 flex items-center gap-1">
              <Link
                href={prevHref}
                aria-label="Previous date range"
                className="rounded-md p-1 text-[#42526e] hover:bg-[#f4f5f7] dark:text-muted-foreground dark:hover:bg-surface-subtle"
              >
                <ChevronLeft className="size-4" />
              </Link>
              <span className="inline-flex items-center gap-1.5 rounded-md border border-[#dfe1e6] bg-white px-3 py-1.5 text-[14px] font-medium whitespace-nowrap text-[#172b4d] dark:border-border dark:bg-surface dark:text-foreground">
                {formatRangeLabel(windowFrom, windowTo)}
                <Info className="size-3.5 text-[#6b7785]" aria-hidden />
              </span>
              {windowTo >= today ? (
                <span className="rounded-md p-1 text-[#c1c7d0]" aria-hidden>
                  <ChevronRight className="size-4" />
                </span>
              ) : (
                <Link
                  href={nextHref}
                  aria-label="Next date range"
                  className="rounded-md p-1 text-[#42526e] hover:bg-[#f4f5f7] dark:text-muted-foreground dark:hover:bg-surface-subtle"
                >
                  <ChevronRight className="size-4" />
                </Link>
              )}
            </div>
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
        {FILTERS.map((f) => {
          const active = query.status === f.id;
          return (
            <Link
              key={f.id}
              href={buildTimesheetReviewHref("/employer/payroll/timesheets", rangeQuery, { status: f.id })}
              aria-current={active ? "page" : undefined}
              className={
                active
                  ? "inline-flex h-8 items-center rounded-md bg-[#0052cc] px-3 text-[13px] font-medium text-white"
                  : "inline-flex h-8 items-center rounded-md bg-white px-3 text-[13px] font-medium text-[#172b4d] shadow-sm hover:bg-[#fafbfc] dark:bg-surface dark:text-foreground dark:hover:bg-surface-subtle"
              }
            >
              {f.id === "all" ? f.label : `${f.label} (${counts[f.id]})`}
            </Link>
          );
        })}
      </div>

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
        ) : !visibleWeeks.length ? (
          <div className="px-4 py-10 text-center">
            <p className="text-[15px] font-medium text-[#172b4d] dark:text-foreground">
              No timesheets match these filters
            </p>
            <p className="mt-1 text-[14px] text-[#6b7785]">
              Move the date range, or create a timesheet for an employee.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-[#ebecf0] dark:divide-border">
            {visibleWeeks.map((week) => {
              const href = employerTimesheetsHref({ employeeId: week.employeeId, week: week.monday });
              return (
                <li key={week.key}>
                  <Link
                    href={href}
                    className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 hover:bg-[#fafbfc] dark:hover:bg-surface-subtle"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[15px] font-semibold text-[#172b4d] dark:text-foreground">{week.name}</span>
                        <XeroStatusPill tone={statusTone(week.status)}>{WEEK_STATUS_LABEL[week.status]}</XeroStatusPill>
                      </div>
                      <p className="mt-0.5 text-[13px] text-[#6b7785]">{weekCaption(week.monday, week.sunday, week.edited)}</p>
                    </div>
                    <div className="flex items-center gap-4">
                      <span className="text-[15px] font-medium text-[#172b4d] tabular-nums dark:text-foreground">
                        {formatHours(week.hours)}
                      </span>
                      <MoreVertical className="size-5 text-[#6b7785]" aria-hidden />
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </XeroPanel>
      </div>
    </>
  );
}
