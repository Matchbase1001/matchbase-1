import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays, ChevronRight, CircleCheck, Clock, Layers, Megaphone, Phone, Send, TriangleAlert, UserPlus, Users, Zap, type LucideIcon } from "lucide-react";
import { MetricTile, MetricTileGrid, SurfaceSection } from "@/components/shell/app-page";
import { Avatar, PageHeader } from "@/components/ui/misc";
import { BrandHero, HeroChip, HeroLink, HeroRing } from "@/components/ui/hero";
import { employerNotificationSection, isEmployerInboxNotification } from "@/lib/chat/employer-notifications";
import type { Notification } from "@/lib/domain/types";
import type { Employee, ShiftAssignment, ShiftDemand, Timesheet } from "@/lib/domain/workforce";
import { isGettingStartedEmployment } from "@/lib/workforce/employment-lifecycle";
import { assembleRequestTracker, type TrackedRequest } from "@/lib/workforce/request-tracker";
import { workplaceAvailabilityReady } from "@/lib/workforce/workplace-selection";
import { employerScheduleHref, employerTeamHref, weekMondayParam } from "@/lib/workforce/workplace-hrefs";
import { cn, formatDate } from "@/lib/utils";
import { requireEmployer } from "@/server/auth/session";
import { dataMode } from "@/server/db";
import { db } from "@/server/demo/store";
import { photoSrcByEmployee } from "@/server/queries/employee-photos";
import { listNotificationsForUser, loadOrgWorkforce, type OrgWorkforceBundle } from "@/server/queries/workplace";
import { loadManageWorkspace } from "@/server/queries/manage-workspace";
import { teamsOverview } from "@/server/actions/teams-app";
import { ClockLog, type ClockLogEntry } from "@/components/workforce/clock-log";
import { filterEmployeesForWorkspace } from "@/lib/workforce/manage-workspace";
import { WorkspaceCreateWizard } from "@/components/workforce/workspace-create-wizard";

export const metadata: Metadata = { title: "Teams · Home" };

/**
 * Matchbase Teams management home. Counts are derived from workforce records
 * at read time. Hiring pipeline work stays out of this page.
 */
export default async function TeamsHomePage() {
  const ctx = await requireEmployer();
  const canRoster = ctx.can("roster:view");
  const canEditRoster = ctx.can("roster:edit");
  const canPeople = ctx.can("employees:view");
  const canAddPeople = ctx.can("employees:edit") || ctx.can("import:run");
  const canPay = ctx.can("payroll:view") || ctx.can("payroll:manage_data");
  const canRequests =
    ctx.can("requests:submit") ||
    ctx.can("requests:approve") ||
    ctx.can("roster:view") ||
    ctx.can("onboarding:review") ||
    ctx.can("timesheets:approve");
  if (!canRoster && !canPeople && !ctx.can("timesheets:approve") && !canPay && !ctx.can("onboarding:review")) {
    return (
      <>
        <PageHeader title="Matchbase Teams" description="Your access does not include team management tools." />
        <p className="text-sm text-muted-foreground">
          If you are an employee, open{" "}
          <Link href="/candidate/employee?view=overview" className="font-medium text-primary hover:underline">
            My work
          </Link>
          .
        </p>
      </>
    );
  }

  const mode = dataMode();
  const manage = await loadManageWorkspace(ctx.org);
  if (manage.needsCreate) return <WorkspaceCreateWizard firstWorkspace />;
  const loaded = await loadOrgWorkforce(ctx.org.id);
  const scopedEmployees = filterEmployeesForWorkspace(loaded.employees, manage.workplace?.id);
  const scopedIds = new Set(scopedEmployees.map((employee) => employee.id));
  const workforce = {
    ...loaded,
    employees: scopedEmployees,
    shiftDemands: loaded.shiftDemands.filter((shift) => !manage.workplace || shift.workplaceId === manage.workplace.id),
    shiftAssignments: loaded.shiftAssignments.filter((assignment) => scopedIds.has(assignment.employeeId)),
    timesheets: loaded.timesheets.filter((sheet) => scopedIds.has(sheet.employeeId)),
    extraHoursRequests: loaded.extraHoursRequests.filter((request) => scopedIds.has(request.employeeId)),
    shiftSwapRequests: loaded.shiftSwapRequests.filter((request) => scopedIds.has(request.fromEmployeeId) || Boolean(request.toEmployeeId && scopedIds.has(request.toEmployeeId))),
    attendanceCorrections: loaded.attendanceCorrections.filter((request) => scopedIds.has(request.employeeId)),
    attendanceEvents: loaded.attendanceEvents.filter((event) => scopedIds.has(event.employeeId)),
  };
  const tz = manage.workplace?.timezone || ctx.org.settings?.timezone || "Australia/Sydney";
  const now = new Date();
  const today = dayKey(now, tz);
  const scheduleHref = employerScheduleHref({ week: weekMondayParam(now.toISOString(), tz) });

  const team = workforce.employees.filter((employee) => employee.status === "active");
  const activeCount = team.length;
  const missingAvailability = canPeople ? team.filter((employee) => !workplaceAvailabilityReady(employee)) : [];
  const starters = canPeople ? workforce.employees.filter((employee) => isGettingStartedEmployment(employee.status)) : [];
  const todaysShifts = canRoster
    ? workforce.shiftDemands
        .filter((shift) => shift.status !== "cancelled" && dayKey(new Date(shift.startsAt), shift.timezone || tz) === today)
        .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
    : [];
  const openRequests = canRequests ? openWorkplaceRequests(ctx.org.id, workforce, mode) : [];
  const awaitingPay = canPay
    ? workforce.timesheets.filter((sheet) => sheet.status === "approved" && !sheet.consumedByPayRunId && !sheet.reservedByPayRunId)
    : [];
  const outstanding = missingAvailability.length + starters.length + awaitingPay.length;

  const updates = (await workplaceUpdates(ctx.user.id, ctx.org.id, mode)).slice(0, 3);

  const actions = actionItems({ missingAvailability, openRequests, starters, awaitingPay });
  // Who's 10+ minutes into today's shift without clocking in (also sends the late alerts, at most every 5 minutes).
  const overview = manage.workplace ? await teamsOverview({ workplaceId: manage.workplace.id }) : null;
  const late = overview?.ok ? ((overview.data as { late?: { employeeId: string; name: string; mobile: string | null; startsAt: string; minutesLate: number }[] }).late ?? []) : [];
  const clockLog = overview?.ok ? ((overview.data as { clockLog?: ClockLogEntry[] }).clockLog ?? []) : [];
  const latePhotos = await photoSrcByEmployee(workforce.employees.filter((employee) => late.some((row) => row.employeeId === employee.id) || clockLog.some((row) => row.employeeId === employee.id)));

  type OverviewPerson = { name: string; clock?: string; paidMinutes?: number };
  const overviewData = overview?.ok ? (overview.data as { todayShifts?: { open?: number; people: OverviewPerson[] }[]; approvals?: { shifts: number; leave: number; timesheets: number } }) : null;
  const todayPeople = (overviewData?.todayShifts ?? []).flatMap((shift) => shift.people);
  const rosteredToday = new Set(todayPeople.map((p) => p.name)).size;
  const onNow = todayPeople.filter((p) => p.clock === "clocked_in" || p.clock === "on_break").length;
  const onBreak = todayPeople.filter((p) => p.clock === "on_break").length;
  const openSpots = (overviewData?.todayShifts ?? []).reduce((sum, shift) => sum + (shift.open ?? 0), 0);
  const approvalCount = overviewData?.approvals ? overviewData.approvals.shifts + overviewData.approvals.leave + overviewData.approvals.timesheets : openRequests.length;

  return (
    <>
      <PageHeader eyebrow="Matchbase Teams" title={manage.workplace?.label ?? "Team overview"} description={`${ctx.org.name} · ${new Date().toLocaleDateString("en-AU", { weekday: "long", day: "numeric", month: "long", timeZone: tz })}`} />

      {canRoster ? (
        <BrandHero>
          <HeroChip dot={late.length ? "amber" : rosteredToday ? "mint" : undefined}>
            {late.length ? `${late.length} late · check in with them` : rosteredToday ? "Today · everyone accounted for" : "Today"}
          </HeroChip>
          <div className="mt-5 flex flex-wrap items-center gap-6">
            <HeroRing value={rosteredToday ? onNow / rosteredToday : 0} label={`${onNow}/${rosteredToday}`} sublabel="on shift" />
            <div className="min-w-0 flex-1">
              <p className="text-3xl font-bold tracking-tight sm:text-4xl">{onNow ? `${onNow} working now` : rosteredToday ? "No one in yet" : "No one rostered today"}</p>
              <p className="mt-1.5 text-sm text-[#bfd3f7]">
                {todaysShifts.length} shift{todaysShifts.length === 1 ? "" : "s"} today · {rosteredToday} rostered{onBreak ? ` · ${onBreak} on break` : ""}
              </p>
              {openSpots ? <p className="mt-1 text-sm font-semibold text-amber-300">{openSpots} open spot{openSpots === 1 ? "" : "s"} to fill</p> : null}
            </div>
          </div>
          <div className="mt-6 flex flex-wrap gap-2">
            <HeroLink href={scheduleHref} solid icon={<CalendarDays aria-hidden />}>
              Roster
            </HeroLink>
            {canRequests ? (
              <HeroLink href="/employer/requests?tab=workplace" icon={<CircleCheck aria-hidden />}>
                {approvalCount ? `Approve ${approvalCount}` : "Requests"}
              </HeroLink>
            ) : null}
            <HeroLink href="/employer/messages/team" icon={<Megaphone aria-hidden />}>
              Announce
            </HeroLink>
          </div>
        </BrandHero>
      ) : null}

      {late.length ? (
        <section className="mb-6 overflow-hidden rounded-3xl border border-card-border bg-surface shadow-card">
          <div className="flex items-center gap-2 bg-danger-bg px-5 py-3 text-sm font-semibold text-danger-fg">
            <TriangleAlert className="size-4" aria-hidden />
            {late.length} not clocked in
            <span className="font-normal">· they&apos;ve been sent a reminder</span>
          </div>
          <ul className="divide-y divide-border">
            {late.map((l) => (
              <li key={`${l.employeeId}-${l.startsAt}`} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
                <Avatar name={l.name} src={latePhotos[l.employeeId]} className="size-9 bg-danger-bg text-danger-fg" />
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{l.name}</span>
                  <span className="block text-muted-foreground">
                    {l.minutesLate} min since their {new Date(l.startsAt).toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit", timeZone: tz })} start
                  </span>
                </span>
                <span className="flex gap-2">
                  {l.mobile ? (
                    <a href={`tel:${l.mobile.replace(/\s+/g, "")}`} className="inline-flex h-9 items-center gap-1.5 rounded-full bg-primary-soft px-3 font-semibold text-primary hover:bg-primary/15">
                      <Phone className="size-4" aria-hidden />
                      Call
                    </a>
                  ) : null}
                  <Link href={employerTeamHref({ employeeId: l.employeeId })} className="inline-flex h-9 items-center rounded-full px-3 font-semibold text-primary hover:bg-primary-soft">
                    Open
                  </Link>
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {manage.workplace && (canRoster || ctx.can("timesheets:approve")) ? <ClockLog entries={clockLog} timeZone={tz} photos={latePhotos} /> : null}

      <MetricTileGrid>
        {canPeople ? (
          <MetricTile href="/employer/employees" icon={Users} iconClassName={ICON_TONE.people} label="Team members" value={team.length} sub={activeCount === team.length ? "On the team now" : `${activeCount} active`} />
        ) : null}
        {canRoster ? (
          <MetricTile
            href={scheduleHref}
            icon={CalendarDays}
            iconClassName={ICON_TONE.shifts}
            label="Today’s shifts"
            value={todaysShifts.length}
            sub={shiftStatSub(todaysShifts, workforce.shiftAssignments)}
            alert={todaysShifts.some((shift) => shortfall(shift, workforce.shiftAssignments) > 0)}
          />
        ) : null}
        {canRequests ? (
          <MetricTile href="/employer/requests?tab=workplace" icon={CircleCheck} iconClassName={ICON_TONE.requests} label="Pending requests" value={openRequests.length} sub={openRequests.length ? "Waiting for a decision" : "None open"} alert={openRequests.length > 0} />
        ) : null}
        <MetricTile href="#needs-you" icon={Layers} iconClassName={ICON_TONE.tasks} label="Outstanding tasks" value={outstanding} sub={outstandingSub(missingAvailability.length, starters.length, awaitingPay.length)} alert={outstanding > 0} />
      </MetricTileGrid>

      <SurfaceSection id="needs-you" className="mb-4" icon={Users} iconClassName={ICON_TONE.people} title="What needs you" description="Availability, requests, starters and pay. Open the record to decide.">
        {actions.length ? (
          <ul className="divide-y divide-border">
            {actions.map((item) => {
              const Icon = ACTION_ICON[item.symbol];
              return (
                <li key={item.id} className="py-1 first:pt-0 last:pb-0">
                  <Link href={item.href} className="flex items-center gap-3 rounded-xl px-1 py-2.5 transition-colors hover:bg-surface-subtle">
                    <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg", ICON_TONE[item.symbol])}>
                      <Icon className="size-4" aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium">{item.title}</span>
                      <span className="block text-sm text-muted-foreground">{item.detail}</span>
                    </span>
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                    <span className="sr-only">{item.action}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Nothing needs a decision right now.</p>
        )}
      </SurfaceSection>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <SurfaceSection icon={Megaphone} iconClassName={ICON_TONE.updates} title="Team updates" description="Workplace alerts for you.">
          {updates.length ? (
            <ul className="divide-y divide-border">
              {updates.map((item) => (
                <li key={item.id} className="py-3 first:pt-0 last:pb-0">
                  <Link href={item.href} className="block">
                    <span className="block text-sm font-medium hover:underline">{item.title}</span>
                    <span className="block text-sm text-muted-foreground">{item.detail}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">No workplace updates yet.</p>
          )}
        </SurfaceSection>

        {canRoster ? (
          <SurfaceSection
            icon={CalendarDays}
            iconClassName={ICON_TONE.shifts}
            title="Today’s shifts"
            description="Confirmed cover on today’s schedule."
            action={
              <Link href={scheduleHref} className="text-sm font-medium text-primary hover:underline">
                View schedule
              </Link>
            }
          >
            {todaysShifts.length ? (
              <ul className="divide-y divide-border">
                {todaysShifts.slice(0, 5).map((shift) => {
                  const filled = confirmedCount(shift, workforce.shiftAssignments);
                  const short = Math.max(0, shift.requiredHeadcount - filled);
                  return (
                    <li key={shift.id} className="py-3 first:pt-0 last:pb-0">
                      <Link
                        href={employerScheduleHref({ week: weekMondayParam(shift.startsAt, shift.timezone || tz), workplaceId: shift.workplaceId, shiftId: shift.id })}
                        className="block rounded-lg hover:bg-surface-subtle"
                      >
                        <span className="flex items-start justify-between gap-3">
                          <span>
                            <span className="block text-sm font-medium">{shift.roleTitle}</span>
                            <span className="block text-sm text-muted-foreground">
                              {formatShiftWhen(shift)} · {shift.workplaceLabel}
                            </span>
                          </span>
                          <span className={short ? "shrink-0 text-xs font-medium text-warning-fg" : "shrink-0 text-xs font-medium text-positive-fg"}>
                            {short ? `Short ${short}` : `${filled} of ${shift.requiredHeadcount} confirmed`}
                          </span>
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">No shifts today.</p>
            )}
            {todaysShifts.length > 5 ? (
              <p className="mt-3 text-sm text-muted-foreground">{todaysShifts.length - 5} more on the schedule.</p>
            ) : null}
          </SurfaceSection>
        ) : null}
      </div>

      <SurfaceSection className="mt-4" icon={Zap} iconClassName={ICON_TONE.tasks} title="Quick actions" description="Shortcuts into the existing tools.">
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          {canEditRoster ? <QuickAction href="/employer/roster?view=new" icon={CalendarDays} tone={ICON_TONE.shifts} label="Create a shift" /> : null}
          {canPeople && canAddPeople ? <QuickAction href="/employer/employees" icon={UserPlus} tone={ICON_TONE.starters} label="Add a team member" /> : null}
          {canPay ? <QuickAction href="/employer/payroll" icon={Layers} tone={ICON_TONE.tasks} label="Prepare pay" /> : null}
          <QuickAction href="/employer/messages/team" icon={Send} tone={ICON_TONE.message} label="Send a message" />
        </div>
      </SurfaceSection>
    </>
  );
}

const ICON_TONE = {
  people: "bg-primary-soft text-primary",
  shifts: "bg-primary-soft text-primary",
  requests: "bg-positive-bg text-positive-fg",
  tasks: "bg-[#efe8ff] text-[#6d28d9] dark:bg-[#2a2148] dark:text-[#c4b5fd]",
  availability: "bg-primary-soft text-primary",
  pay: "bg-[#efe8ff] text-[#6d28d9] dark:bg-[#2a2148] dark:text-[#c4b5fd]",
  starters: "bg-positive-bg text-positive-fg",
  updates: "bg-primary-soft text-primary",
  message: "bg-[#fde8f3] text-[#db2777] dark:bg-[#3a1c32] dark:text-[#f9a8d4]",
} as const;

type ActionSymbol = "availability" | "pay" | "starters" | "requests";

const ACTION_ICON: Record<ActionSymbol, LucideIcon> = {
  availability: CalendarDays,
  pay: Clock,
  starters: UserPlus,
  requests: CircleCheck,
};

function QuickAction({ href, icon: Icon, label, tone }: { href: string; icon: LucideIcon; label: string; tone: string }) {
  return (
    <Link href={href} className="flex flex-col items-center gap-2 rounded-xl border border-border bg-surface-subtle/50 px-3 py-4 text-center transition-colors hover:border-primary/40 hover:bg-surface-subtle">
      <span className={cn("flex size-11 items-center justify-center rounded-xl", tone)}>
        <Icon className="size-5" aria-hidden />
      </span>
      <span className="text-sm font-medium">{label}</span>
    </Link>
  );
}

function outstandingSub(missing: number, starters: number, timesheets: number): string {
  const parts: string[] = [];
  if (missing) parts.push(`${missing} without availability`);
  if (starters) parts.push(`${starters} starter${starters === 1 ? "" : "s"}`);
  if (timesheets) parts.push(`${timesheets} timesheet${timesheets === 1 ? "" : "s"} to pay`);
  return parts.join(" · ") || "Nothing waiting";
}

function nameList(names: string[]): string {
  const shown = names.slice(0, 3);
  const rest = names.length - shown.length;
  return rest > 0 ? `${shown.join(", ")} and ${rest} more` : shown.join(", ");
}

function actionItems({
  missingAvailability,
  openRequests,
  starters,
  awaitingPay,
}: {
  missingAvailability: Employee[];
  openRequests: TrackedRequest[];
  starters: Employee[];
  awaitingPay: Timesheet[];
}): { id: string; symbol: ActionSymbol; title: string; detail: string; href: string; action: string }[] {
  const items: { id: string; symbol: ActionSymbol; title: string; detail: string; href: string; action: string }[] = [];
  if (missingAvailability.length === 1) {
    const person = missingAvailability[0]!;
    items.push({
      id: `availability_${person.id}`,
      symbol: "availability",
      title: `${person.fullName} has not submitted availability`,
      detail: "The schedule can still be built. Proposing a shift asks them to confirm.",
      href: employerTeamHref({ employeeId: person.id }),
      action: "Open person",
    });
  } else if (missingAvailability.length > 1) {
    items.push({
      id: "availability",
      symbol: "availability",
      title: `${missingAvailability.length} people have not submitted availability`,
      detail: nameList(missingAvailability.map((person) => person.fullName)),
      href: "/employer/employees",
      action: "Review people",
    });
  }
  if (openRequests.length === 1) {
    const request = openRequests[0]!;
    items.push({
      id: request.id,
      symbol: "requests",
      title: request.subjectLabel,
      detail: request.nextAction,
      href: request.subjectHref.startsWith("/employer") ? request.subjectHref : "/employer/requests?tab=workplace",
      action: "Open request",
    });
  } else if (openRequests.length > 1) {
    items.push({
      id: "requests",
      symbol: "requests",
      title: `${openRequests.length} pending requests`,
      detail: openRequests[0]?.subjectLabel ?? "Open the requests list to decide.",
      href: "/employer/requests?tab=workplace",
      action: "Open requests",
    });
  }
  if (starters.length === 1) {
    const person = starters[0]!;
    items.push({
      id: `starter_${person.id}`,
      symbol: "starters",
      title: `${person.fullName} is still getting started`,
      detail: `${person.roleTitle}. Start date ${formatDate(person.startDate)}.`,
      href: employerTeamHref({ employeeId: person.id }),
      action: "Open person",
    });
  } else if (starters.length > 1) {
    items.push({
      id: "starters",
      symbol: "starters",
      title: `${starters.length} new starters`,
      detail: starters
        .slice(0, 3)
        .map((person) => person.fullName)
        .join(", "),
      href: employerTeamHref({ tab: "onboarding" }),
      action: "Review starters",
    });
  }
  if (awaitingPay.length) {
    items.push({
      id: "pay_prepare",
      symbol: "pay",
      title: `${awaitingPay.length} approved timesheet${awaitingPay.length === 1 ? "" : "s"} not in a pay run`,
      detail: "Prepare pay for the chosen schedule and period when ready. Live payment stays blocked.",
      href: "/employer/payroll",
      action: "Prepare pay",
    });
  }
  return items;
}

function openWorkplaceRequests(orgId: string, workforce: OrgWorkforceBundle, mode: ReturnType<typeof dataMode>): TrackedRequest[] {
  return assembleRequestTracker({
    orgId,
    employees: workforce.employees.filter((employee) => employee.status === "active"),
    swaps: workforce.shiftSwapRequests,
    extraHours: workforce.extraHoursRequests,
    corrections: workforce.attendanceCorrections,
    onboardingTasks: mode === "demo" ? (db().onboardingTasks ?? []) : [],
    timesheets: workforce.timesheets.filter((sheet) => workforce.employees.some((employee) => employee.id === sheet.employeeId && employee.status === "active")),
    shifts: workforce.shiftDemands,
    maps: { employeeName: (id) => workforce.employees.find((employee) => employee.id === id)?.fullName },
    kinds: ["leave", "absence", "swap", "extra_hours", "attendance_correction", "onboarding_review", "payroll_enquiry"],
    openOnly: true,
  });
}

async function workplaceUpdates(userId: string, orgId: string, mode: ReturnType<typeof dataMode>): Promise<{ id: string; title: string; detail: string; href: string }[]> {
  const rows: Notification[] = mode === "demo" ? db().notifications.filter((item) => item.userId === userId) : await listNotificationsForUser(userId);
  return rows
    .filter((item) => isEmployerInboxNotification(item))
    .filter((item) => !item.orgId || item.orgId === orgId)
    .filter((item) => employerNotificationSection(item) === "workplace")
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .flatMap((item) => {
      const href = safeEmployerHref(item.href);
      if (!href) return [];
      return [{ id: item.id, title: item.title, detail: item.body || formatDate(item.createdAt), href }];
    });
}

function safeEmployerHref(href?: string): string | undefined {
  if (!href || !href.startsWith("/") || href.startsWith("//") || href.includes("\\")) return undefined;
  return href.startsWith("/employer") || href.startsWith("/candidate") ? href : undefined;
}

function confirmedCount(shift: ShiftDemand, assignments: ShiftAssignment[]): number {
  return new Set(assignments.filter((item) => item.shiftId === shift.id && item.status === "confirmed").map((item) => item.employeeId)).size;
}

function shortfall(shift: ShiftDemand, assignments: ShiftAssignment[]): number {
  return Math.max(0, shift.requiredHeadcount - confirmedCount(shift, assignments));
}

function shiftStatSub(shifts: ShiftDemand[], assignments: ShiftAssignment[]): string {
  if (!shifts.length) return "Nothing scheduled today";
  const short = shifts.filter((shift) => shortfall(shift, assignments) > 0).length;
  return short ? `${short} still short of confirmed cover` : "Confirmed cover is in place";
}

function formatShiftWhen(shift: ShiftDemand): string {
  const zone = shift.timezone || "Australia/Sydney";
  const time = new Intl.DateTimeFormat("en-AU", { timeZone: zone, hour: "numeric", minute: "2-digit" });
  return `${time.format(new Date(shift.startsAt))}–${time.format(new Date(shift.endsAt))}`;
}

function dayKey(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}
