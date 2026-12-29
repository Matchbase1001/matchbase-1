import Link from "next/link";
import { CalendarClock, Clock, MapPin } from "lucide-react";
import { AssignmentRespondButtons } from "@/components/workforce/actions";
import { ScheduleRequestSwapButton, ScheduleSwapRespondButtons, ScheduleSwapWithdrawButton, type SwapEligibleOption } from "@/components/workforce/schedule-request-swap-button";
import { CancelMyShiftButton } from "@/components/workforce/shift-cancel-pickup";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/misc";
import { addDaysToDate, zonedParts } from "@/lib/workforce/intervals";
import { mondayOf } from "@/lib/workforce/my-hours";
import { cn } from "@/lib/utils";

export type EmployeeScheduleShift = {
  id: string;
  startsAt: string;
  endsAt: string;
  timeZone: string;
  roleTitle: string;
  workplaceLabel: string;
  status: string;
  statusLabel: string;
  breakNotes: string[];
  paidHours: string;
  cancelled: boolean;
  focused: boolean;
  past: boolean;
  canRespond: boolean;
  waitingConfirm: boolean;
  cancelLabel: string | null;
  swapEligible: SwapEligibleOption[] | null;
};

export type EmployeeSwapNotice = {
  id: string;
  highlighted: boolean;
  status: string;
  text: string;
  canRespond: boolean;
  canWithdraw: boolean;
};

function dayParts(date: string) {
  const value = new Date(`${date}T12:00:00Z`);
  return {
    weekday: value.toLocaleDateString("en-AU", { weekday: "short", timeZone: "UTC" }),
    day: value.toLocaleDateString("en-AU", { day: "numeric", timeZone: "UTC" }),
    month: value.toLocaleDateString("en-AU", { month: "short", timeZone: "UTC" }),
    long: value.toLocaleDateString("en-AU", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }),
  };
}

function prettyDate(date: string) {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString("en-AU", { day: "numeric", month: "short", timeZone: "UTC" });
}

function weekTitle(weekStart: string, today: string) {
  const thisWeek = mondayOf(today);
  const range = `${prettyDate(weekStart)} – ${prettyDate(addDaysToDate(weekStart, 6))}`;
  if (weekStart === thisWeek) return `This week · ${range}`;
  if (weekStart === addDaysToDate(thisWeek, 7)) return `Next week · ${range}`;
  if (weekStart === addDaysToDate(thisWeek, -7)) return `Last week · ${range}`;
  return range;
}

function timeLabel(iso: string, timeZone: string) {
  return new Date(iso).toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit", timeZone });
}

function statusTone(status: string, cancelled: boolean): "positive" | "warning" | "primary" | "danger" | "neutral" {
  if (cancelled) return "danger";
  if (status === "confirmed") return "positive";
  if (status === "accepted") return "primary";
  if (status === "proposed") return "warning";
  if (status === "declined" || status === "withdrawn") return "neutral";
  return "neutral";
}

function isOpenShift(shift: EmployeeScheduleShift) {
  return !shift.cancelled && shift.status !== "declined" && shift.status !== "withdrawn";
}

function groupByWeek(shifts: EmployeeScheduleShift[]) {
  const weeks = new Map<string, Map<string, EmployeeScheduleShift[]>>();
  for (const shift of shifts) {
    const date = zonedParts(shift.startsAt, shift.timeZone).date;
    const week = mondayOf(date);
    const days = weeks.get(week) ?? new Map<string, EmployeeScheduleShift[]>();
    const list = days.get(date) ?? [];
    list.push(shift);
    days.set(date, list);
    weeks.set(week, days);
  }
  return [...weeks.entries()].sort(([a], [b]) => a.localeCompare(b));
}

function ShiftCard({ shift }: { shift: EmployeeScheduleShift }) {
  const date = zonedParts(shift.startsAt, shift.timeZone).date;
  const parts = dayParts(date);
  return (
    <article
      id={`assignment-${shift.id}`}
      className={cn(
        "flex flex-col gap-4 rounded-2xl border bg-surface p-4 sm:flex-row sm:items-stretch",
        shift.cancelled ? "border-border bg-surface-subtle" : "border-card-border",
        shift.status === "proposed" && !shift.cancelled ? "border-warning-fg/35" : null,
        shift.focused ? "ring-2 ring-primary" : null,
        shift.past || shift.status === "withdrawn" || shift.status === "declined" ? "opacity-80" : null,
      )}
    >
      <div className="flex w-16 shrink-0 flex-col items-center justify-center rounded-xl bg-primary-soft px-2 py-3 text-primary">
        <span className="text-[11px] font-semibold tracking-wide uppercase">{parts.weekday}</span>
        <span className="text-2xl font-semibold leading-none tabular-nums">{parts.day}</span>
        <span className="mt-1 text-[11px] font-medium">{parts.month}</span>
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className={cn("text-lg font-semibold tracking-tight text-navy tabular-nums", shift.cancelled ? "line-through" : null)}>
              {timeLabel(shift.startsAt, shift.timeZone)} – {timeLabel(shift.endsAt, shift.timeZone)}
            </p>
            <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
              <span>{shift.roleTitle}</span>
              {shift.workplaceLabel ? (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="size-3.5" aria-hidden />
                  {shift.workplaceLabel}
                </span>
              ) : null}
            </p>
          </div>
          <Badge tone={statusTone(shift.status, shift.cancelled)}>{shift.cancelled ? "Cancelled" : shift.statusLabel}</Badge>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {shift.paidHours ? (
            <span className="inline-flex items-center gap-1 rounded-lg bg-surface-subtle px-2 py-1 text-xs font-medium text-foreground">
              <Clock className="size-3.5 text-muted-foreground" aria-hidden />
              {shift.paidHours} paid
            </span>
          ) : null}
          {shift.breakNotes.map((note) => (
            <span key={note} className="rounded-lg bg-surface-subtle px-2 py-1 text-xs text-muted-foreground">
              {note}
            </span>
          ))}
        </div>
        {shift.cancelled ? <p className="mt-3 text-sm text-danger-fg">This shift was cancelled by your employer.</p> : null}
        {shift.waitingConfirm ? <p className="mt-3 text-sm text-muted-foreground">Accepted. Waiting for your employer to confirm.</p> : null}
        {shift.canRespond || shift.cancelLabel || shift.swapEligible ? (
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {shift.canRespond ? <AssignmentRespondButtons assignmentId={shift.id} /> : null}
            {shift.cancelLabel ? <CancelMyShiftButton assignmentId={shift.id} label={shift.cancelLabel} /> : null}
            {shift.swapEligible ? <ScheduleRequestSwapButton assignmentId={shift.id} eligible={shift.swapEligible} /> : null}
          </div>
        ) : null}
      </div>
    </article>
  );
}

function WeekBlock({ weekStart, days, today }: { weekStart: string; days: Map<string, EmployeeScheduleShift[]>; today: string }) {
  return (
    <section className="space-y-3">
      <h3 className="text-sm font-semibold text-navy">{weekTitle(weekStart, today)}</h3>
      {[...days.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([date, shifts]) => (
          <div key={date} className="space-y-2">
            <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{dayParts(date).long}</p>
            <div className="space-y-2">
              {shifts.map((shift) => (
                <ShiftCard key={shift.id} shift={shift} />
              ))}
            </div>
          </div>
        ))}
    </section>
  );
}

export function EmployeeSchedule({
  pickupHref,
  description,
  swaps,
  shifts,
  today,
}: {
  pickupHref: string | null;
  description: string;
  swaps: EmployeeSwapNotice[];
  shifts: EmployeeScheduleShift[];
  today: string;
}) {
  const upcoming = shifts.filter((shift) => !shift.past);
  const earlier = shifts.filter((shift) => shift.past);
  const proposed = upcoming.filter((shift) => shift.status === "proposed" && isOpenShift(shift)).length;
  const confirmed = upcoming.filter((shift) => (shift.status === "confirmed" || shift.status === "accepted") && isOpenShift(shift)).length;
  const next = upcoming.find((shift) => isOpenShift(shift));

  return (
    <section className="mb-4 rounded-3xl border border-card-border bg-surface p-5 shadow-card sm:p-6">
      <div className="mb-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-navy">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary">
              <CalendarClock className="size-4" aria-hidden />
            </span>
            Schedule
          </h2>
          {pickupHref ? (
            <Button asChild size="sm">
              <Link href={pickupHref}>Pick up shifts</Link>
            </Button>
          ) : null}
        </div>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{description}</p>
      </div>

      {shifts.length ? (
        <div className="mb-5 grid gap-3 sm:grid-cols-3">
          <div className="rounded-2xl border border-border bg-surface-subtle px-4 py-3">
            <p className="text-xs text-muted-foreground">Waiting on you</p>
            <p className="mt-1 text-2xl font-semibold text-navy tabular-nums">{proposed}</p>
          </div>
          <div className="rounded-2xl border border-border bg-surface-subtle px-4 py-3">
            <p className="text-xs text-muted-foreground">Confirmed ahead</p>
            <p className="mt-1 text-2xl font-semibold text-navy tabular-nums">{confirmed}</p>
          </div>
          <div className="rounded-2xl border border-border bg-surface-subtle px-4 py-3">
            <p className="text-xs text-muted-foreground">Next shift</p>
            <p className="mt-1 text-sm font-semibold text-navy">
              {next ? `${dayParts(zonedParts(next.startsAt, next.timeZone).date).weekday} ${timeLabel(next.startsAt, next.timeZone)}` : "None rostered"}
            </p>
          </div>
        </div>
      ) : null}

      {swaps.length ? (
        <div className="mb-5 space-y-2">
          <h3 className="text-sm font-semibold text-navy">Swap and cover</h3>
          <ul className="space-y-2">
            {swaps.map((swap) => (
              <li
                key={swap.id}
                id={`swap-${swap.id}`}
                className={cn(
                  "flex flex-wrap items-center gap-3 rounded-2xl border border-warning-fg/30 bg-warning-bg/40 px-4 py-3 text-sm",
                  swap.highlighted ? "ring-2 ring-primary" : null,
                )}
              >
                <Badge tone="warning">{swap.status}</Badge>
                <span className="min-w-0 flex-1">{swap.text}</span>
                {swap.canRespond ? <ScheduleSwapRespondButtons swapId={swap.id} /> : null}
                {swap.canWithdraw ? <ScheduleSwapWithdrawButton swapId={swap.id} /> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {upcoming.length ? (
        <div className="space-y-6">
          {groupByWeek(upcoming).map(([weekStart, days]) => (
            <WeekBlock key={weekStart} weekStart={weekStart} days={days} today={today} />
          ))}
        </div>
      ) : shifts.length ? (
        <p className="text-sm text-muted-foreground">No upcoming shifts. Earlier shifts are listed below.</p>
      ) : (
        <EmptyState title="No shifts assigned yet" description="When your employer proposes or confirms a shift, it will appear here by day." className="py-10" />
      )}

      {earlier.length ? (
        <details className="mt-6 rounded-2xl border border-border bg-surface-subtle px-4 py-3">
          <summary className="cursor-pointer text-sm font-medium text-navy">Earlier shifts · {earlier.length}</summary>
          <div className="mt-4 space-y-6">
            {groupByWeek(earlier).map(([weekStart, days]) => (
              <WeekBlock key={weekStart} weekStart={weekStart} days={days} today={today} />
            ))}
          </div>
        </details>
      ) : null}
    </section>
  );
}
