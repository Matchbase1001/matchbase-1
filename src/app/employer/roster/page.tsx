import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CalendarDays, CircleCheck, Clock, Users } from "lucide-react";
import { EmptyState } from "@/components/ui/misc";
import { ExceptionStrip, MetricTile, MetricTileGrid } from "@/components/shell/app-page";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireEmployer } from "@/server/auth/session";
import { dataMode } from "@/server/db";
import type { DemoState } from "@/server/demo/state";
import { db } from "@/server/demo/store";
import { photoSrcByEmployee } from "@/server/queries/employee-photos";
import { loadOrgWorkforce } from "@/server/queries/workplace";
import { markLivePayrollState } from "@/server/payroll/live-als";
import { OPERATIONAL_COVERAGE_STATUSES } from "@/lib/workforce/coverage";
import { internalOptions, shiftGaps, wf } from "@/server/services/workforce";
import {
  ExtraHoursEmployerActions,
  LeaveEmployerActions,
} from "@/components/workforce/actions";
import { RequestTrackerList } from "@/components/workforce/request-tracker-list";
import { assembleRequestTracker } from "@/lib/workforce/request-tracker";
import { ScheduleWeekGrid } from "@/components/workforce/schedule-week-grid";
import { ScheduleShiftDrawer, type ScheduleDrawerShift } from "@/components/workforce/schedule-shift-drawer";
import { ScheduleSecondaryActions } from "@/components/workforce/schedule-secondary-actions";
import { AutoRosterPanel } from "@/components/workforce/auto-roster-panel";
import { rosterGaps } from "@/lib/workforce/roster-gaps";
import { MonthRosterGrid } from "@/components/workforce/month-roster-grid";
import { estimateLabourCost, rulesForIndustry } from "@/lib/workforce/labour-cost";
import { wageBand, wagePercent } from "@/lib/sales/hourly";
import { holidayDatesFor, holidayGroupForTimeZone } from "@/lib/payroll/au-holidays";
import { activeEmployeesForWeek, buildScheduleWeekModel, shiftLocalDay } from "@/lib/workforce/schedule-week";
import { addDaysToDate } from "@/lib/workforce/intervals";
import { weekMondayParam } from "@/lib/workforce/workplace-hrefs";
import { summariseAvailability } from "@/lib/domain/time";
import { externalGapMatches, gapWeekday } from "@/lib/workforce/external-gap";
import { aliasFor, isDiscoverableBy } from "@/server/queries/marketplace";
import { projectBreakPlanning } from "@/lib/workforce/break-planning-view";
import { workplaceIndustryForOrg } from "@/lib/workforce/award-breaks";
import type { Employee } from "@/lib/domain/workforce";
import type { DraftCoveragePerson } from "@/lib/workforce/draft-people";

export const metadata: Metadata = { title: "Schedule" };

function formatHours(minutes: number) {
  if (minutes <= 0) return "0h";
  const hours = minutes / 60;
  const rounded = hours >= 10 ? Math.round(hours) : Math.round(hours * 10) / 10;
  return `${rounded}h`;
}

function formatUncoveredHours(minutes: number) {
  return `${formatHours(minutes)} uncovered`;
}

function formatAud(cents: number) {
  return new Intl.NumberFormat("en-AU", { style: "currency", currency: "AUD" }).format(cents / 100);
}

function coveragePerson(employee: Employee): DraftCoveragePerson {
  return {
    id: employee.id,
    fullName: employee.fullName,
    roleTitle: employee.roleTitle,
    orgId: employee.orgId,
    workplaceIds: employee.workplaceIds,
    skills: employee.skills,
    qualifications: employee.qualifications.map((item) => ({ name: item.name, expiresAt: item.expiresAt, source: item.source })),
    status: employee.status,
    startDate: employee.startDate,
    endDate: employee.endDate,
    availability: employee.availability,
    leave: (employee.leave ?? []).map((item) => ({ startsAt: item.startsAt, endsAt: item.endsAt, status: item.status })),
    maxWeeklyHours: employee.maxWeeklyHours,
    rulesVerified: employee.rulesVerified,
  };
}

export default async function RosterPage({
  searchParams,
}: {
  searchParams: Promise<{
    week?: string;
    workplaceId?: string;
    gaps?: string;
    shiftId?: string;
    assignmentId?: string;
    date?: string;
    employeeId?: string;
    start?: string;
    end?: string;
    role?: string;
    status?: string;
    q?: string;
    view?: string;
    highlight?: string;
    /** day | week (default) | month */
    range?: string;
    month?: string;
  }>;
}) {
  const ctx = await requireEmployer("roster:view");
  const sp = await searchParams;
  // Demo keeps full store (templates). Supabase uses WorkforceRepo slices including swaps/extra hours.
  let state: DemoState;
  if (dataMode() === "demo") {
    state = wf(db());
  } else {
    const workforce = await loadOrgWorkforce(ctx.org.id);
    state = markLivePayrollState({
      employees: workforce.employees,
      shiftDemands: workforce.shiftDemands,
      shiftAssignments: workforce.shiftAssignments,
      shiftSwapRequests: workforce.shiftSwapRequests,
      extraHoursRequests: workforce.extraHoursRequests,
      timesheets: workforce.timesheets,
    } as DemoState);
  }
  const tz = ctx.org.settings?.timezone || "Australia/Sydney";
  const weekMonday = sp.week || (sp.date ? weekMondayParam(`${sp.date}T12:00:00Z`, tz) : weekMondayParam(new Date().toISOString(), tz));
  const weekEnd = addDaysToDate(weekMonday, 6);
  const { loadManageWorkspace } = await import("@/server/queries/manage-workspace");
  const manage = await loadManageWorkspace(ctx.org);
  const workplaces = manage.workplace ? [manage.workplace] : [];
  const workplaceId = manage.workplace?.id ?? sp.workplaceId;
  const gapsOnly = sp.gaps === "1";
  const focusShiftId = sp.shiftId;
  const selectedDay = sp.date && sp.date >= weekMonday && sp.date <= weekEnd ? sp.date : weekMonday;
  const roleFilter = sp.role?.trim() || undefined;
  const statusFilter = sp.status?.trim() || undefined;
  const qFilter = sp.q?.trim() || undefined;

  const allGaps = shiftGaps(state, ctx.org.id, { assignmentStatuses: ["proposed", "accepted", "confirmed"] });
  const rows = allGaps
    .filter(({ shift }) => {
      const startDay = shiftLocalDay(shift);
      if (startDay < weekMonday || startDay > weekEnd) return false;
      if (workplaceId && shift.workplaceId !== workplaceId) return false;
      return true;
    })
    .filter(({ gaps }) => (gapsOnly ? gaps.length > 0 : true))
    .sort((a, b) => a.shift.startsAt.localeCompare(b.shift.startsAt));

  const employees = activeEmployeesForWeek(state.employees ?? [], ctx.org.id, workplaceId);
  const assignments = (state.shiftAssignments ?? []).filter((a) => a.orgId === ctx.org.id);

  const costPlace = (ctx.org.workplaces ?? []).find((w) => w.id === workplaceId) ?? ctx.org.workplaces?.[0];
  const awardCost = estimateLabourCost({
    shifts: rows.flatMap(({ shift }) =>
      assignments
        .filter((a) => a.shiftId === shift.id && (a.status === "proposed" || a.status === "accepted" || a.status === "confirmed"))
        .map((a) => ({ shiftId: shift.id, employeeId: a.employeeId, startsAt: a.startsAt, endsAt: a.endsAt, breaks: a.plannedBreaks ?? [] })),
    ),
    employees: (state.employees ?? []).filter((e) => e.orgId === ctx.org.id),
    weekStart: weekMonday,
    timeZone: costPlace?.timezone || tz,
    holidays: new Set(holidayDatesFor(holidayGroupForTimeZone(costPlace?.timezone || tz))),
    rules: rulesForIndustry(costPlace?.industry),
  });

  const salesView =
    ctx.can("payroll:view") && costPlace
      ? await (await import("@/server/sales/view")).workplaceSalesWeek(ctx.org.id, costPlace.id, weekMonday, costPlace.timezone || tz).catch(() => null)
      : null;
  const salesPct = salesView && awardCost.wagesCents > 0 && awardCost.missingRate.length === 0 ? wagePercent(awardCost.totalCents, salesView.forecastCents) : null;

  const model = buildScheduleWeekModel({
    weekMonday,
    employees,
    gapRows: rows,
    assignments,
    filters: { role: roleFilter, q: qFilter, status: statusFilter, gapsOnly },
  });
  const photos = await photoSrcByEmployee(employees);
  for (const row of model.employees) row.photoUrl = photos[row.id];

  // Employees' own roles (Manager, Part-time supervisor…) plus the roles used on shifts.
  const roles = [...new Set([...employees.map((e) => e.roleTitle), ...rows.map((r) => r.shift.roleTitle)].map((r) => r?.trim()).filter(Boolean) as string[])].sort((a, b) => a.localeCompare(b));

  const pendingLeave = (state.employees ?? [])
    .filter((e) => e.orgId === ctx.org.id && e.status === "active")
    .flatMap((e) => (e.leave ?? []).filter((l) => l.status === "pending").map((l) => ({ employee: e, leave: l })));

  const activeEmployeeIds = new Set((state.employees ?? []).filter((e) => e.orgId === ctx.org.id && e.status === "active").map((e) => e.id));
  const pendingExtra = (state.extraHoursRequests ?? []).filter((r) => r.orgId === ctx.org.id && r.status === "pending" && activeEmployeeIds.has(r.employeeId));

  const weekShiftIds = new Set(
    allGaps
      .filter(({ shift }) => {
        const startDay = shiftLocalDay(shift);
        if (startDay < weekMonday || startDay > weekEnd) return false;
        if (workplaceId && shift.workplaceId !== workplaceId) return false;
        return true;
      })
      .map(({ shift }) => shift.id),
  );
  const scheduledShifts = weekShiftIds.size;
  const pendingCover = assignments.filter(
    (a) => weekShiftIds.has(a.shiftId) && (a.status === "proposed" || a.status === "accepted"),
  ).length;
  const confirmedRows = shiftGaps(state, ctx.org.id, { assignmentStatuses: [...OPERATIONAL_COVERAGE_STATUSES] }).filter(({ shift }) => {
    const startDay = shiftLocalDay(shift);
    if (startDay < weekMonday || startDay > weekEnd) return false;
    if (workplaceId && shift.workplaceId !== workplaceId) return false;
    return true;
  });
  const gapRows = confirmedRows.filter(({ gaps }) => gaps.length > 0);
  const unfilledShifts = gapRows.length;
  const unfilledHeadcount = gapRows.reduce((sum, { gaps }) => sum + Math.max(...gaps.map((g) => g.missing), 0), 0);
  const uncoveredWorkerMinutes = confirmedRows.reduce((sum, row) => sum + (row.uncoveredWorkerMinutes ?? 0), 0);
  const proposedUncovered = rows.reduce((sum, row) => sum + (row.uncoveredWorkerMinutes ?? 0), 0);
  const proposedOnlyMinutes = Math.max(0, uncoveredWorkerMinutes - proposedUncovered);
  const gapsHref = `/employer/roster?week=${weekMonday}${workplaceId ? `&workplaceId=${workplaceId}` : ""}&gaps=1`;

  let drawerShift: ScheduleDrawerShift | null = null;
  if (focusShiftId) {
    const focused = rows.find((r) => r.shift.id === focusShiftId) ?? allGaps.find((r) => r.shift.id === focusShiftId && r.shift.orgId === ctx.org.id);
    if (focused) {
      const { shift, gaps, segments, uncoveredWorkerMinutes: shiftUncovered } = focused;
      const shiftAssignments = assignments.filter((a) => a.shiftId === shift.id && a.status !== "declined" && a.status !== "withdrawn");
      const options = internalOptions(state, shift);
      drawerShift = {
        id: shift.id,
        revision: shift.revision,
        workplaceId: shift.workplaceId,
        workplaceLabel: shift.workplaceLabel,
        roleTitle: shift.roleTitle,
        startsAt: shift.startsAt,
        endsAt: shift.endsAt,
        timezone: shift.timezone,
        requiredHeadcount: shift.requiredHeadcount,
        status: shift.status,
        breaks: shift.breaks ?? [],
        breakPlanNote: shift.breakPlanNote,
        hasGap: gaps.length > 0,
        peakShort: gaps.length ? Math.max(...gaps.map((g) => g.missing)) : 0,
        uncoveredWorkerMinutes: shiftUncovered ?? 0,
        segments,
        assignments: shiftAssignments.map((a) => {
          const emp = (state.employees ?? []).find((e) => e.id === a.employeeId);
          return {
            id: a.id,
            employeeId: a.employeeId,
            employeeName: emp?.fullName ?? a.employeeId,
            userId: emp?.userId,
            status: a.status,
            version: a.version,
            startsAt: a.startsAt,
            endsAt: a.endsAt,
            plannedBreaks: a.plannedBreaks,
            breakPlanNote: a.breakPlanNote,
          };
        }),
        options: options.map((o) => ({
          employeeId: o.employeeId,
          name: o.name,
          status: o.status,
          reasons: o.reasons,
          costCentsEstimate: o.costCentsEstimate,
        })),
        suitableCount: options.filter((option) => option.status === "eligible_full" || option.status === "eligible_partial").length,
        externalCount: 0,
        externalPeople: [],
      };
      if (gaps.length > 0 && ctx.can("marketplace:search") && dataMode() === "demo") {
        const employed = (state.employees ?? []).filter((employee) => employee.orgId === ctx.org.id).flatMap((employee) => (employee.candidateId ? [employee.candidateId] : []));
        const visible = db().candidates.filter((candidate) => isDiscoverableBy(candidate, ctx.org.id));
        const matches = externalGapMatches(shift, visible, employed);
        const day = gapWeekday(shift);
        drawerShift.externalCount = matches.length;
        drawerShift.externalPeople = matches.slice(0, 8).map((match) => ({
          id: match.candidateId,
          alias: aliasFor(match.candidateId),
          reasons: match.reasons,
        }));
        const query = new URLSearchParams({ q: shift.roleTitle, day });
        drawerShift.talentHref = `/employer/talent-pool?${query.toString()}`;
      }
    }
  }

  const canEdit = ctx.can("roster:edit");
  const openCreate = sp.view === "new" || Boolean(sp.employeeId && sp.date && !focusShiftId);
  const createEmployee = sp.employeeId
    ? (state.employees ?? []).find((e) => e.id === sp.employeeId && e.orgId === ctx.org.id)
    : undefined;
  const createPlanning = createEmployee ? projectBreakPlanning(createEmployee) : null;
  const createForEmployee = createEmployee && createPlanning
    ? {
        id: createEmployee.id,
        fullName: createEmployee.fullName,
        roleTitle: createEmployee.roleTitle,
        instrumentConfirmation: createPlanning.instrumentConfirmation,
        arrangementChanges: createPlanning.arrangementChanges,
        availabilitySummary: createEmployee.availability
          ? summariseAvailability(createEmployee.availability)
          : "No availability submitted yet — proposing will ask them to confirm.",
      }
    : null;

  return (
    <>
      <header className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="text-sm font-medium text-primary">Workplace</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight text-navy sm:text-4xl">Schedule</h1>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted-foreground">
            Plan shifts, manage cover and keep your team&apos;s schedule up to date.
          </p>
        </div>
        <nav aria-label="Schedule views" className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-border/70 bg-surface/60 p-1">
          <Link href="/employer/roster" aria-current="page" className="rounded-lg bg-primary-soft px-3 py-1.5 text-sm font-medium text-foreground">
            Schedule
          </Link>
          <Link href="/employer/payroll/timesheets" className="rounded-lg px-3 py-1.5 text-sm font-medium text-muted-foreground hover:bg-surface-subtle hover:text-foreground">
            Timesheets
          </Link>
        </nav>
      </header>

      <MetricTileGrid className="md:grid-cols-4">
        <MetricTile
          icon={CalendarDays}
          iconClassName="bg-primary-soft text-primary"
          label="Scheduled shifts"
          value={scheduledShifts}
          sub="This week"
          className="overflow-hidden bg-[radial-gradient(120%_90%_at_100%_130%,color-mix(in_oklab,var(--primary)_22%,transparent),transparent_58%)]"
        />
        <MetricTile
          href="/employer/employees"
          icon={Users}
          iconClassName="bg-primary-soft text-primary"
          label="Employees"
          value={employees.length}
          sub="On this schedule"
        />
        <MetricTile
          href={unfilledShifts > 0 ? gapsHref : undefined}
          icon={Clock}
          iconClassName="bg-[#fde8f3] text-[#db2777] dark:bg-[#3a1c32] dark:text-[#f9a8d4]"
          label="Unfilled shifts"
          value={unfilledShifts}
          sub={unfilledShifts > 0 ? "Short on confirmed cover" : "None short"}
          alert={unfilledShifts > 0}
          className="overflow-hidden bg-[radial-gradient(120%_90%_at_100%_130%,color-mix(in_oklab,#f472b6_22%,transparent),transparent_58%)]"
        />
        <MetricTile
          icon={CircleCheck}
          iconClassName="bg-positive-bg text-positive-fg"
          label="Pending cover"
          value={pendingCover}
          sub={pendingCover > 0 ? "Proposed or accepted" : "Nothing waiting"}
          alert={pendingCover > 0}
          className="overflow-hidden bg-[radial-gradient(120%_90%_at_100%_130%,color-mix(in_oklab,var(--positive)_22%,transparent),transparent_58%)]"
        />
      </MetricTileGrid>

      {unfilledShifts > 0 ? (
        <ExceptionStrip href={gapsHref} linkLabel="Show gaps only">
          <span className="font-medium">
            {unfilledShifts} shift{unfilledShifts === 1 ? "" : "s"} short
          </span>
          {gapRows[0] ? (
            <>
              {" "}
              <Link href={`/employer/roster?week=${weekMonday}${workplaceId ? `&workplaceId=${workplaceId}` : ""}&shiftId=${gapRows[0].shift.id}`} className="font-medium text-primary hover:underline">
                Find people
              </Link>
            </>
          ) : null}
          <span className="text-muted-foreground">
            {" "}
            · {unfilledHeadcount} headcount · {formatHours(uncoveredWorkerMinutes)} confirmed shortage
            {proposedOnlyMinutes > 0 ? ` · ${formatHours(proposedOnlyMinutes)} of that is only proposed, not confirmed cover` : ""}
          </span>
        </ExceptionStrip>
      ) : null}

      {(pendingLeave.length > 0 || pendingExtra.length > 0 || awardCost.paidMinutes > 0) ? (
        <MetricTileGrid className="xl:grid-cols-3">
          {pendingLeave.length > 0 || pendingExtra.length > 0 ? (
            <>
              <MetricTile label="Pending leave" value={pendingLeave.length} sub="Awaiting a decision" alert={pendingLeave.length > 0} />
              <MetricTile label="Extra hours" value={pendingExtra.length} sub="Pending requests" alert={pendingExtra.length > 0} />
            </>
          ) : null}
          <MetricTile
            label="Estimated wages + super"
            value={awardCost.wagesCents > 0 ? formatAud(awardCost.totalCents) : "Incomplete"}
            sub={
              awardCost.missingRate.length > 0
                ? `${formatAud(awardCost.wagesCents)} wages + ${formatAud(awardCost.superCents)} super. ${awardCost.missingRate.length} ${awardCost.missingRate.length === 1 ? "person has" : "people have"} no hourly rate, so their hours aren't costed.`
                : `${formatAud(awardCost.wagesCents)} wages + ${formatAud(awardCost.superCents)} super (12%), with award penalty rates. An estimate, not approved pay.`
            }
            alert={awardCost.missingRate.length > 0}
          />
          {salesView ? (
            <MetricTile
              href="/employer/sales"
              label="Wages vs sales"
              value={salesPct != null ? `${salesPct}%` : "–"}
              sub={`About ${formatAud(salesView.forecastCents)} sales this week (Square${salesView.actualCents ? ", actual so far plus a typical week" : ", typical week"}). ${
                salesPct == null
                  ? "Add hourly rates to the rostered people to compare wages with sales."
                  : wageBand(salesPct) === "high"
                    ? "High: check quiet hours."
                    : wageBand(salesPct) === "lean"
                      ? "Lean: check busy hours are covered."
                      : "In a healthy range for retail."
              }`}
              alert={wageBand(salesPct) === "high"}
            />
          ) : null}
        </MetricTileGrid>
      ) : null}

      <AutoRosterPanel
        weekMonday={weekMonday}
        workplaceId={workplaceId}
        workplaceLabel={manage.workplace?.label ?? ctx.org.name}
        initialPlan={ctx.org.settings.staffingPlans?.[workplaceId || ctx.org.workplaces?.[0]?.id || "wp_main"] ?? null}
        openPlaces={(() => {
          const place = workplaceId || ctx.org.workplaces?.[0]?.id || "wp_main";
          const live = new Set(["proposed", "accepted", "confirmed"]);
          return (state.shiftDemands ?? [])
            .filter((s) => s.orgId === ctx.org.id && s.status !== "cancelled" && s.workplaceId === place && shiftLocalDay(s) >= weekMonday && shiftLocalDay(s) <= weekEnd)
            .reduce((t, s) => t + Math.max(0, (s.requiredHeadcount ?? 1) - (state.shiftAssignments ?? []).filter((a) => a.shiftId === s.id && live.has(a.status)).length), 0);
        })()}
        draftCount={
          (state.shiftDemands ?? []).filter((s) => {
            if (s.orgId !== ctx.org.id || s.status !== "draft") return false;
            if ((workplaceId || ctx.org.workplaces?.[0]?.id || "wp_main") !== s.workplaceId) return false;
            const day = shiftLocalDay(s);
            return day >= weekMonday && day <= weekEnd;
          }).length
        }
        canEdit={canEdit}
        canPublish={ctx.can("roster:publish")}
      />

      <Suspense fallback={null}>
        <ScheduleSecondaryActions
          workplaces={workplaces}
          canEdit={canEdit}
          weekMonday={weekMonday}
          weekEnd={weekEnd}
          gapsOnly={gapsOnly}
          roles={roles}
          role={roleFilter}
          status={statusFilter}
          q={qFilter}
          defaultDate={sp.date || selectedDay}
          defaultStart={sp.start}
          defaultEnd={sp.end}
          openCreate={openCreate}
          workplaceId={workplaceId}
          createForEmployee={createForEmployee}
          timezone={tz}
          industry={ctx.org.industry}
          breakRules={{
            industryId: (manage.workplace?.industry ?? workplaceIndustryForOrg(ctx.org).industry?.id) || null,
            unpaidMealMinutes: workplaceIndustryForOrg(ctx.org).unpaidMealMinutes,
          }}
          teamMembers={employees.map((e) => {
            const planning = projectBreakPlanning(e);
            return {
              id: e.id,
              fullName: e.fullName,
              roleTitle: e.roleTitle,
              instrumentConfirmation: planning.instrumentConfirmation,
              arrangementChanges: planning.arrangementChanges,
            };
          })}
          coverageTeam={(state.employees ?? []).filter((employee) => employee.orgId === ctx.org.id && employee.status === "active").map(coveragePerson)}
          coverageAssignments={assignments.map((assignment) => ({
            employeeId: assignment.employeeId,
            shiftId: assignment.shiftId,
            startsAt: assignment.startsAt,
            endsAt: assignment.endsAt,
            status: assignment.status,
          }))}
          canSearchTalent={ctx.can("marketplace:search")}
        />
      </Suspense>

      {(pendingLeave.length > 0 || pendingExtra.length > 0) && canEdit ? (
        <Card className="mb-4">
          <CardHeader>
            <CardTitle>Pending requests</CardTitle>
            <p className="text-sm text-muted-foreground">
              Leave and extra-hours decisions affect schedule eligibility. Full tracker:{" "}
              <Link href="/employer/requests?tab=workplace" className="text-primary hover:underline">
                Requests
              </Link>
              .
            </p>
          </CardHeader>
          <CardContent>
            <RequestTrackerList
              compact
              rows={assembleRequestTracker({
                orgId: ctx.org.id,
                employees: state.employees ?? [],
                extraHours: state.extraHoursRequests ?? [],
                shifts: state.shiftDemands ?? [],
                kinds: ["leave", "absence", "extra_hours"],
                openOnly: true,
                maps: {
                  employeeName: (id) => (state.employees ?? []).find((e) => e.id === id)?.fullName,
                  userName: (id) => (state.users ?? []).find((u) => u.id === id)?.name,
                },
              })}
              actionsById={Object.fromEntries([
                ...pendingLeave.map(({ leave }) => [leave.id, <LeaveEmployerActions key={leave.id} leaveId={leave.id} />] as const),
                ...pendingExtra.map((r) => [r.id, <ExtraHoursEmployerActions key={r.id} requestId={r.id} />] as const),
              ])}
            />
          </CardContent>
        </Card>
      ) : null}

      {!rows.length && model.employees.length === 0 ? (
        <EmptyState title="No shifts this week" description="Create a shift or move to another week. Use workplace filter to focus one location." />
      ) : (
        <Suspense fallback={null}>
          {sp.range === "month" ? (
            <MonthRosterGrid
              month={/^\d{4}-\d{2}$/.test(sp.month ?? "") ? sp.month! : selectedDay.slice(0, 7)}
              timeZone={tz}
              workplaceId={workplaceId || ctx.org.workplaces?.[0]?.id || "wp_main"}
              plan={ctx.org.settings.staffingPlans?.[workplaceId || ctx.org.workplaces?.[0]?.id || "wp_main"]}
              shifts={(state.shiftDemands ?? []).filter((x) => x.orgId === ctx.org.id)}
              assignments={(state.shiftAssignments ?? []).filter((x) => x.orgId === ctx.org.id)}
            />
          ) : (
          <ScheduleWeekGrid
            missing={(() => {
              const place = workplaceId || ctx.org.workplaces?.[0]?.id || "wp_main";
              return rosterGaps({
                plan: ctx.org.settings.staffingPlans?.[place],
                weekMonday,
                timeZone: tz,
                workplaceId: place,
                shifts: (state.shiftDemands ?? []).filter((x) => x.orgId === ctx.org.id),
                assignments: (state.shiftAssignments ?? []).filter((x) => x.orgId === ctx.org.id),
              });
            })()}
            model={sp.range === "day" ? { ...model, dayColumns: [selectedDay] } : model}
            weekMonday={weekMonday}
            workplaceId={workplaceId}
            focusShiftId={focusShiftId}
            selectedDay={selectedDay}
            timeZone={tz}
            canEdit={canEdit}
          />
          )}
        </Suspense>
      )}

      <Suspense fallback={null}>
        <ScheduleShiftDrawer shift={drawerShift} workplaces={workplaces} canEdit={canEdit} weekMonday={weekMonday} />
      </Suspense>
    </>
  );
}
