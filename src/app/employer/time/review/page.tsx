import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { PageHeader } from "@/components/ui/misc";
import { Button } from "@/components/ui/button";
import { TimeReviewTable, type ReviewRow } from "@/components/workforce/time-review-table";
import type { MemberLocations } from "@/lib/domain/types";
import type { Employee } from "@/lib/domain/workforce";
import { periodBounds, hoursText } from "@/lib/payroll/export/hours";
import { periodFromSearch, periodLabel, shiftPeriod, PERIOD_LENGTHS } from "@/lib/payroll/export/period";
import { fencesForEmployee } from "@/lib/workforce/geofence";
import { flagsForTimesheet, forgottenClockOuts, payableMinutes, punchesFor } from "@/lib/workforce/time-exceptions";
import { zonedParts } from "@/lib/workforce/intervals";
import { requireEmployer } from "@/server/auth/session";
import { loadTimeWindow } from "@/server/queries/time-window";

export const metadata: Metadata = { title: "Review timesheets" };

/** Server render time; this page is rendered per request. */
const requestTimeMs = () => Date.now();

const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

export default async function TimeReviewPage({ searchParams }: { searchParams: Promise<{ from?: string; days?: string; show?: string }> }) {
  const ctx = await requireEmployer();
  const canApprove = ctx.can("timesheets:approve");
  if (!canApprove) {
    return <PageHeader title="Review timesheets" description="Approving timesheets needs the timesheets approval permission. Ask an owner to add it to your access." />;
  }
  const sp = await searchParams;
  const tz = ctx.org.settings.timezone || "Australia/Melbourne";
  const period = periodFromSearch(sp, tz);
  const { fromIso, toIso } = periodBounds(period);
  const window = await loadTimeWindow(ctx.org.id, fromIso, toIso);

  const workplaces = ctx.org.workplaces ?? [];
  const { loadManageWorkspace } = await import("@/server/queries/manage-workspace");
  const { employeeInManageWorkspace } = await import("@/lib/workforce/manage-workspace");
  const manage = await loadManageWorkspace(ctx.org);
  const visible = window.employees.filter(
    (e) => e.status === "active" && employeeInLocation(e, ctx.access.locations, workplaces) && employeeInManageWorkspace(e, manage.workplace?.id),
  );
  const byId = new Map(visible.map((e) => [e.id, e]));
  const correctionFor = new Set(window.pendingCorrections.map((c) => c.relatedTimesheetId).filter(Boolean) as string[]);
  const eventsByEmployee = new Map<string, typeof window.attendanceEvents>();
  for (const ev of window.attendanceEvents) {
    const list = eventsByEmployee.get(ev.employeeId) ?? [];
    list.push(ev);
    eventsByEmployee.set(ev.employeeId, list);
  }

  const rows: ReviewRow[] = [];
  for (const t of window.timesheets) {
    const e = byId.get(t.employeeId);
    if (!e || t.status === "draft") continue;
    const events = eventsByEmployee.get(e.id) ?? [];
    const locationRequired = fencesForEmployee(workplaces, e.workplaceIds ?? []).length > 0;
    const flags = flagsForTimesheet({ timesheet: t, events, locationRequired, pendingCorrection: correctionFor.has(t.id) });
    const punches = punchesFor(t, events);
    const geoNote = punches
      .map((p) => {
        const g = (p.metadata as { geo?: { status?: string; distanceM?: number; accuracyM?: number } } | undefined)?.geo;
        if (!g?.status || g.distanceM === undefined) return null;
        return `${p.kind === "clock_in" ? "In" : "Out"}: ${g.distanceM} m from venue (±${g.accuracyM ?? "?"} m)`;
      })
      .filter(Boolean)
      .join(" · ");
    const start = zonedParts(t.startsAt, tz);
    const end = zonedParts(t.endsAt, tz);
    rows.push({
      id: t.id,
      employeeName: e.fullName,
      date: start.date,
      startTime: hhmm(start.minutes),
      endTime: hhmm(end.minutes),
      paidHours: hoursText(payableMinutes(t)),
      status: t.status,
      returnReason: t.returnReason,
      flags,
      geoNote: geoNote || undefined,
      ownSheet: t.submittedBy === ctx.user.id,
    });
  }
  rows.sort((a, b) => a.date.localeCompare(b.date) || a.employeeName.localeCompare(b.employeeName));

  const stillIn = forgottenClockOuts(
    window.attendanceEvents.filter((e) => byId.has(e.employeeId)),
    requestTimeMs(),
  ).map((x) => ({
    name: byId.get(x.employeeId)?.fullName ?? "Team member",
    since: `${zonedParts(x.since, tz).date} ${hhmm(zonedParts(x.since, tz).minutes)}`,
  }));

  const nav = (from: string, days = period.days) => `/employer/time/review?from=${from}&days=${days}`;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Time & pay"
        title="Review timesheets"
        description="Clean timesheets (clocked in and out at the venue, normal length, meal break taken) can be approved in one go. Only the ones that need a look are listed separately."
        actions={
          <Button asChild variant="secondary">
            <Link href={`/employer/time/export?from=${period.start}&days=${period.days}`}>Export approved hours</Link>
          </Button>
        }
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button asChild variant="ghost" size="sm">
          <Link href={nav(shiftPeriod(period, -1))} aria-label="Previous period">
            <ChevronLeft />
          </Link>
        </Button>
        <span className="text-sm font-medium">{periodLabel(period)}</span>
        <Button asChild variant="ghost" size="sm">
          <Link href={nav(shiftPeriod(period, 1))} aria-label="Next period">
            <ChevronRight />
          </Link>
        </Button>
        <span className="ml-2 text-[13px] text-muted-foreground">Period length:</span>
        {PERIOD_LENGTHS.map((d) => (
          <Link
            key={d}
            href={nav(period.start, d)}
            className={`rounded-md px-2 py-1 text-[13px] ${d === period.days ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-surface-subtle"}`}
          >
            {d === 7 ? "Week" : d === 14 ? "Fortnight" : "4 weeks"}
          </Link>
        ))}
      </div>

      {stillIn.length ? (
        <div className="rounded-lg border border-warning-fg/30 bg-warning-bg/50 p-3 text-sm">
          <p className="font-medium">
            {stillIn.length} {stillIn.length === 1 ? "person is" : "people are"} still clocked in after 14 hours, probably a missed clock out:
          </p>
          <p className="mt-1 text-[13px]">{stillIn.map((s) => `${s.name} (since ${s.since})`).join(", ")}</p>
          <p className="mt-1 text-[13px] text-muted-foreground">Their hours appear here once they clock out, or once a manager records the clock out for them.</p>
        </div>
      ) : null}

      <TimeReviewTable rows={rows} />
    </div>
  );
}

function employeeInLocation(employee: Employee, locations: MemberLocations, workplaces: readonly { id: string; label: string }[]): boolean {
  if (locations === "all") return true;
  const labels = employee.workplaceIds.map((id) => workplaces.find((w) => w.id === id)?.label ?? "");
  return labels.some((label) => locations.some((city) => label.toLowerCase().includes(city.trim().toLowerCase())));
}
