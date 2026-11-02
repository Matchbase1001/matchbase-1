import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AlertTriangle, ArrowRight } from "lucide-react";
import { PageHeader, EmptyState } from "@/components/ui/misc";
import { SectionSubnav } from "@/components/shell/section-subnav";
import { MetricTile, MetricTileGrid, SidebarHero } from "@/components/shell/app-page";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { requireEmployer } from "@/server/auth/session";
import { db } from "@/server/demo/store";
import { internalOptions, shiftGaps, wf } from "@/server/services/workforce";
import {
  AssignButton,
  ConfirmAssignmentButton,
  CoverPlanPanel,
  CreateShiftForm,
  EditShiftForm,
  ExtraHoursEmployerActions,
  LeaveEmployerActions,
  RosterDraftPanel,
  ShiftActions,
} from "@/components/workforce/actions";
import { ScheduleWeekToolbar } from "@/components/workforce/schedule-week-toolbar";
import { employerTeamHref, employerTeamMessagesHref, weekMondayParam } from "@/lib/workforce/workplace-hrefs";

export const metadata: Metadata = { title: "Schedule" };

const fmt = (iso: string, tz: string) =>
  new Intl.DateTimeFormat("en-AU", { timeZone: tz, weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(iso));

function addDays(monday: string, n: number) {
  const d = new Date(`${monday}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export default async function RosterPage({
  searchParams,
}: {
  searchParams: Promise<{ week?: string; workplaceId?: string; gaps?: string; shiftId?: string; assignmentId?: string; date?: string }>;
}) {
  const ctx = await requireEmployer("roster:view");
  const sp = await searchParams;
  const state = wf(db());
  const tz = ctx.org.settings?.timezone || "Australia/Sydney";
  const weekMonday = sp.week || (sp.date ? weekMondayParam(`${sp.date}T12:00:00Z`, tz) : weekMondayParam(new Date().toISOString(), tz));
  const weekEnd = addDays(weekMonday, 6);
  const workplaces = ctx.org.workplaces?.length ? ctx.org.workplaces : [{ id: "wp_main", label: ctx.org.headquarters || ctx.org.name }];
  const workplaceId = sp.workplaceId;
  const gapsOnly = sp.gaps === "1";
  const focusShiftId = sp.shiftId;

  const allGaps = shiftGaps(state, ctx.org.id);
  const rows = allGaps
    .filter(({ shift }) => {
      const startDay = new Intl.DateTimeFormat("en-CA", { timeZone: shift.timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(shift.startsAt));
      if (startDay < weekMonday || startDay > weekEnd) return false;
      if (workplaceId && shift.workplaceId !== workplaceId) return false;
      return true;
    })
    .filter(({ gaps }) => (gapsOnly ? gaps.length > 0 : true))
    .sort((a, b) => a.shift.startsAt.localeCompare(b.shift.startsAt));

  const pendingLeave = (state.employees ?? [])
    .filter((e) => e.orgId === ctx.org.id)
    .flatMap((e) => (e.leave ?? []).filter((l) => l.status === "pending").map((l) => ({ employee: e, leave: l })));

  const pendingExtra = (state.extraHoursRequests ?? []).filter((r) => r.orgId === ctx.org.id && r.status === "pending");

  const dayColumns = Array.from({ length: 7 }, (_, i) => addDays(weekMonday, i));
  const shiftsThisWeek = rows.length;
  const openGaps = rows.reduce((sum, { gaps }) => sum + gaps.reduce((a, g) => a + g.missing, 0), 0);
  const gapShiftCount = rows.filter(({ gaps }) => gaps.length > 0).length;

  return (
    <>
      <SectionSubnav label="Schedule views" items={[{ href: "/employer/roster", label: "Schedule" }, { href: "/employer/payroll/timesheets", label: "Timesheets" }]} />
      <PageHeader
        eyebrow="Workplace"
        title="Cover the week"
        description="Multi-workplace week view. Confirming cover writes approved hours into Payroll → Timesheets. Proposals do not reduce gaps until confirmed."
      />

      {openGaps > 0 ? (
        <SidebarHero>
          <div className="flex flex-col gap-4 p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <AlertTriangle className="size-5 text-sidebar-muted" aria-hidden />
                <span className="text-sm font-medium text-sidebar-muted">Cover risk this week</span>
              </div>
              <p className="mt-2 text-3xl font-semibold tracking-tight tabular-nums sm:text-4xl">
                {openGaps} open gap{openGaps === 1 ? "" : "s"}
              </p>
              <p className="mt-1 text-sm text-sidebar-muted">
                Across {gapShiftCount} shift{gapShiftCount === 1 ? "" : "s"} — propose cover, then confirm to close the hole.
              </p>
            </div>
            <Button asChild className="bg-white text-[#14213d] hover:bg-white/90">
              <Link href={`/employer/roster?week=${weekMonday}${workplaceId ? `&workplaceId=${workplaceId}` : ""}&gaps=1`}>
                Show gaps only
                <ArrowRight />
              </Link>
            </Button>
          </div>
        </SidebarHero>
      ) : null}

      <MetricTileGrid>
        <MetricTile label="Shifts this week" value={shiftsThisWeek} sub="In the filtered week" />
        <MetricTile
          href={`/employer/roster?week=${weekMonday}${workplaceId ? `&workplaceId=${workplaceId}` : ""}&gaps=1`}
          label="Open gaps"
          value={openGaps}
          sub={gapShiftCount ? `${gapShiftCount} shift${gapShiftCount === 1 ? "" : "s"} short` : "Fully covered"}
          alert={openGaps > 0}
        />
        <MetricTile label="Pending leave" value={pendingLeave.length} sub="Awaiting a decision" alert={pendingLeave.length > 0} />
        <MetricTile label="Extra hours" value={pendingExtra.length} sub="Pending requests" alert={pendingExtra.length > 0} />
      </MetricTileGrid>

      <Suspense fallback={null}>
        <div className="mb-4">
          <ScheduleWeekToolbar weekMonday={weekMonday} workplaces={workplaces} workplaceId={workplaceId} gapsOnly={gapsOnly} />
        </div>
      </Suspense>

      <div className="mb-6 overflow-x-auto rounded-xl border border-border bg-surface">
        <div className="grid min-w-[720px] grid-cols-7 border-b border-border text-center text-xs font-medium text-muted-foreground">
          {dayColumns.map((d) => (
            <div key={d} className="border-r border-border px-2 py-2 last:border-r-0">
              {d}
            </div>
          ))}
        </div>
        <div className="grid min-w-[720px] grid-cols-7">
          {dayColumns.map((d) => {
            const dayShifts = rows.filter(({ shift }) => {
              const startDay = new Intl.DateTimeFormat("en-CA", { timeZone: shift.timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(shift.startsAt));
              return startDay === d;
            });
            return (
              <div key={d} className="min-h-24 space-y-1.5 border-r border-border p-2 last:border-r-0">
                {dayShifts.length === 0 ? <p className="text-[11px] text-muted-foreground/70">—</p> : null}
                {dayShifts.map(({ shift, gaps }) => (
                  <a
                    key={shift.id}
                    href={`#shift-${shift.id}`}
                    className={`block rounded-md border px-1.5 py-1 text-left text-[11px] leading-snug transition-colors hover:border-primary ${
                      focusShiftId === shift.id ? "border-primary bg-primary-soft" : "border-border bg-surface-subtle"
                    }`}
                  >
                    <span className="font-medium text-foreground">{shift.roleTitle}</span>
                    <span className="mt-0.5 block text-muted-foreground">{shift.workplaceLabel}</span>
                    {gaps.length ? <span className="mt-0.5 block text-danger-fg">Gap</span> : <span className="mt-0.5 block text-positive-fg">Covered</span>}
                  </a>
                ))}
              </div>
            );
          })}
        </div>
      </div>

      {ctx.can("roster:edit") ? (
        <Card className="mb-6">
          <CardHeader>
            <CardTitle>Create shift</CardTitle>
          </CardHeader>
          <CardContent>
            <CreateShiftForm workplaces={workplaces} />
          </CardContent>
        </Card>
      ) : null}

      {(pendingLeave.length > 0 || pendingExtra.length > 0) && ctx.can("roster:edit") ? (
        <Card className="mb-6">
          <CardHeader>
            <CardTitle>Pending requests</CardTitle>
            <p className="text-sm text-muted-foreground">Leave and extra-hours decisions affect schedule eligibility.</p>
          </CardHeader>
          <CardContent className="space-y-3">
            {pendingLeave.map(({ employee, leave }) => (
              <div key={leave.id} className="flex flex-wrap items-center gap-2 text-sm">
                <Badge tone="warning">Leave</Badge>
                <Link href={employerTeamHref({ employeeId: employee.id, tab: "time_off" })} className="font-medium hover:underline">
                  {employee.fullName}
                </Link>
                <span className="text-muted-foreground">
                  {leave.kind} · {leave.startsAt.slice(0, 10)} – {leave.endsAt.slice(0, 10)}
                </span>
                <LeaveEmployerActions leaveId={leave.id} />
              </div>
            ))}
            {pendingExtra.map((r) => {
              const emp = (state.employees ?? []).find((e) => e.id === r.employeeId);
              const shift = (state.shiftDemands ?? []).find((s) => s.id === r.shiftId);
              return (
                <div key={r.id} className="flex flex-wrap items-center gap-2 text-sm">
                  <Badge tone="warning">Extra hours</Badge>
                  <span className="font-medium">{emp?.fullName ?? r.employeeId}</span>
                  <span className="text-muted-foreground">{shift?.roleTitle ?? r.shiftId}</span>
                  <ExtraHoursEmployerActions requestId={r.id} />
                </div>
              );
            })}
          </CardContent>
        </Card>
      ) : null}

      <Card className="mb-6">
        <CardHeader>
          <CardTitle>Draft roster builder</CardTitle>
          <p className="text-sm text-muted-foreground">Builds proposals from demand, availability, leave and conditions. Confirmation stays separate.</p>
        </CardHeader>
        <CardContent>
          <RosterDraftPanel canEdit={ctx.can("roster:edit")} />
        </CardContent>
      </Card>

      {!rows.length ? (
        <EmptyState title="No shifts this week" description="Create a shift or move to another week. Use workplace filter to focus one location." />
      ) : (
        <div className="space-y-4">
          {rows.map(({ shift, gaps, segments }) => {
            const options = internalOptions(state, shift);
            const shiftAssignments = (state.shiftAssignments ?? []).filter((a) => a.shiftId === shift.id && a.status !== "declined" && a.status !== "withdrawn");
            const focused = focusShiftId === shift.id;
            return (
              <Card key={shift.id} id={`shift-${shift.id}`} className={focused ? "ring-2 ring-primary" : undefined}>
                <CardHeader>
                  <CardTitle className="flex flex-wrap items-center gap-2">
                    {shift.roleTitle} · {shift.workplaceLabel}{" "}
                    <Badge tone={shift.status === "published" ? "positive" : "neutral"}>{shift.status}</Badge>
                    {gaps.length ? (
                      <Badge tone="danger">
                        {gaps.reduce((a, g) => a + g.missing, 0)} gap segment{gaps.length > 1 ? "s" : ""}
                      </Badge>
                    ) : (
                      <Badge tone="positive">Fully covered</Badge>
                    )}
                  </CardTitle>
                  <p className="text-sm text-muted-foreground">
                    {fmt(shift.startsAt, shift.timezone)} – {fmt(shift.endsAt, shift.timezone)} ({shift.timezone}) · needs {shift.requiredHeadcount}
                  </p>
                </CardHeader>
                <CardContent className="space-y-4">
                  <ul className="space-y-1 text-sm">
                    {segments.map((s) => (
                      <li key={s.startsAt}>
                        {fmt(s.startsAt, shift.timezone)} – {fmt(s.endsAt, shift.timezone)}: {s.assigned}/{s.required} assigned{s.missing ? ` — missing ${s.missing}` : ""}
                      </li>
                    ))}
                  </ul>
                  {ctx.can("roster:edit") ? (
                    <div className="flex flex-wrap items-start gap-2">
                      <ShiftActions shiftId={shift.id} status={shift.status} revision={shift.revision} />
                      <EditShiftForm shift={shift} workplaces={workplaces} />
                    </div>
                  ) : null}
                  {shiftAssignments.length ? (
                    <div>
                      <p className="mb-2 text-sm font-semibold">Cover pipeline (only confirmed cover reduces the gap)</p>
                      <ul className="space-y-1.5 text-sm">
                        {shiftAssignments.map((a) => {
                          const emp = (state.employees ?? []).find((e) => e.id === a.employeeId);
                          return (
                            <li key={a.id} className="flex flex-wrap items-center gap-2">
                              <Link href={employerTeamHref({ employeeId: a.employeeId })} className="font-medium hover:underline">
                                {emp?.fullName ?? a.employeeId}
                              </Link>
                              <Badge tone={a.status === "confirmed" ? "positive" : "warning"}>{a.status}</Badge>
                              <span className="text-muted-foreground">
                                {fmt(a.startsAt, shift.timezone)} – {fmt(a.endsAt, shift.timezone)}
                              </span>
                              {ctx.can("roster:edit") && a.status === "accepted" ? <ConfirmAssignmentButton assignmentId={a.id} version={a.version} /> : null}
                              {a.status === "proposed" ? <span className="text-muted-foreground">waiting for the employee to respond</span> : null}
                              {emp?.userId ? (
                                <Link href={employerTeamMessagesHref({ employeeId: a.employeeId })} className="text-primary hover:underline">
                                  Message
                                </Link>
                              ) : null}
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ) : null}
                  {gaps.length ? <CoverPlanPanel shiftId={shift.id} /> : null}
                  {gaps.length ? (
                    <div>
                      <p className="mb-2 text-sm font-semibold">Internal options (this shift only)</p>
                      <ul className="space-y-1.5 text-sm">
                        {options.map((o) => {
                          const canPropose = o.status === "eligible_full" || o.status === "eligible_partial";
                          return (
                            <li key={o.employeeId} className="flex flex-wrap items-center gap-2">
                              <Link href={employerTeamHref({ employeeId: o.employeeId })} className="font-medium hover:underline">
                                {o.name}
                              </Link>
                              <Badge tone={o.status === "eligible_full" ? "positive" : o.status === "unavailable" ? "danger" : "warning"}>{o.status.replaceAll("_", " ")}</Badge>
                              <span className="text-muted-foreground">
                                {o.reasons.join("; ")}
                                {o.costCentsEstimate ? ` · est. $${(o.costCentsEstimate / 100).toFixed(2)} (synthetic)` : ""}
                              </span>
                              {ctx.can("roster:edit") && canPropose ? <AssignButton shiftId={shift.id} employeeId={o.employeeId} label="Propose cover" /> : null}
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}
