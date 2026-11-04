"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  chipTone,
  type ScheduleChip,
  type ScheduleEmployeeRow,
  type ScheduleWeekModel,
} from "@/lib/workforce/schedule-week";
import { employerScheduleHref } from "@/lib/workforce/workplace-hrefs";
import { useOptionalScheduleSelection } from "@/components/workforce/schedule-selection";

function dayHeading(iso: string) {
  const d = new Date(`${iso}T12:00:00Z`);
  return new Intl.DateTimeFormat("en-AU", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(d);
}

function ChipLink({
  chip,
  weekMonday,
  workplaceId,
  focused,
}: {
  chip: ScheduleChip;
  weekMonday: string;
  workplaceId?: string;
  focused?: boolean;
}) {
  const selection = useOptionalScheduleSelection();
  const selected = selection?.isSelected(chip.shiftId) ?? false;
  const selecting = selection?.selectionMode ?? false;

  const className = cn(
    "block w-full rounded-md border px-1.5 py-1 text-left text-[11px] leading-snug transition-colors hover:border-primary",
    focused || selected ? "border-primary bg-primary-soft" : "border-border bg-surface",
    chip.hasGap && !focused && !selected && "border-danger/40",
  );

  const body = (
    <>
      <span className="font-medium text-foreground">{chip.timeLabel}</span>
      <span className="mt-0.5 block truncate text-muted-foreground">
        {chip.roleAbbrev}
        {chip.siteAbbrev ? ` · ${chip.siteAbbrev}` : ""}
      </span>
      <Badge tone={chipTone(chip.status)} className="mt-1 max-w-full truncate px-1 py-0 text-[10px]">
        {chip.status.replaceAll("_", " ")}
      </Badge>
    </>
  );

  if (selecting && selection) {
    return (
      <button
        type="button"
        className={className}
        title={`${selected ? "Deselect" : "Select"} · ${chip.roleTitle}`}
        aria-pressed={selected}
        onClick={() => selection.toggle(chip.shiftId)}
      >
        {body}
      </button>
    );
  }

  return (
    <Link
      href={employerScheduleHref({
        week: weekMonday,
        workplaceId,
        shiftId: chip.shiftId,
        assignmentId: chip.assignmentId,
        date: chip.day,
      })}
      className={className}
      title={`${chip.roleTitle} · ${chip.workplaceLabel} · ${chip.status}`}
    >
      {body}
    </Link>
  );
}

function EmptyCellLink({
  employeeId,
  date,
  weekMonday,
  workplaceId,
}: {
  employeeId?: string;
  date: string;
  weekMonday: string;
  workplaceId?: string;
}) {
  return (
    <Link
      href={employerScheduleHref({
        week: weekMonday,
        workplaceId,
        employeeId,
        date,
        start: "09:00",
        end: "17:00",
        view: "new",
      })}
      className="flex min-h-10 items-center justify-center rounded-md border border-dashed border-transparent text-[10px] text-muted-foreground/50 transition-colors hover:border-border hover:bg-surface-subtle hover:text-muted-foreground"
      aria-label={employeeId ? `Add shift for ${date}` : `Add unfilled shift for ${date}`}
    >
      +
    </Link>
  );
}

export function ScheduleWeekGrid({
  model,
  weekMonday,
  workplaceId,
  focusShiftId,
  selectedDay,
}: {
  model: ScheduleWeekModel;
  weekMonday: string;
  workplaceId?: string;
  focusShiftId?: string;
  selectedDay: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();

  function setDay(day: string) {
    const params = new URLSearchParams(sp.toString());
    params.set("date", day);
    params.set("week", weekMonday);
    router.replace(`${pathname}?${params.toString()}`);
  }

  const openCount = model.dayColumns.reduce((n, d) => n + (model.openLane[d]?.length ?? 0), 0);

  return (
    <div className="space-y-3">
      {/* Mobile day picker */}
      <div className="flex gap-1 overflow-x-auto md:hidden">
        {model.dayColumns.map((d) => (
          <Button
            key={d}
            type="button"
            size="sm"
            variant={d === selectedDay ? "primary" : "secondary"}
            className="shrink-0"
            onClick={() => setDay(d)}
          >
            {dayHeading(d)}
          </Button>
        ))}
      </div>

      {/* Mobile agenda */}
      <div className="space-y-3 md:hidden">
        <section className="rounded-xl border border-border bg-surface p-3">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Unfilled</p>
          <div className="space-y-1.5">
            {(model.openLane[selectedDay] ?? []).map((chip) => (
              <ChipLink key={`m-open-${chip.shiftId}`} chip={chip} weekMonday={weekMonday} workplaceId={workplaceId} focused={focusShiftId === chip.shiftId} />
            ))}
            <EmptyCellLink date={selectedDay} weekMonday={weekMonday} workplaceId={workplaceId} />
          </div>
        </section>
        {model.employees.length === 0 ? (
          <p className="text-sm text-muted-foreground">No employees match these filters.</p>
        ) : (
          model.employees.map((row) => {
            const chips = row.cells[selectedDay] ?? [];
            return (
              <section key={row.id} className="rounded-xl border border-border bg-surface p-3">
                <div className="mb-2 flex items-baseline justify-between gap-2">
                  <p className="text-sm font-semibold">{row.fullName}</p>
                  <p className="truncate text-xs text-muted-foreground">{row.roleTitle}</p>
                </div>
                {chips.length ? (
                  <div className="space-y-1.5">
                    {chips.map((chip) => (
                      <ChipLink
                        key={`m-${chip.assignmentId ?? chip.shiftId}`}
                        chip={chip}
                        weekMonday={weekMonday}
                        workplaceId={workplaceId}
                        focused={focusShiftId === chip.shiftId}
                      />
                    ))}
                  </div>
                ) : (
                  <EmptyCellLink employeeId={row.id} date={selectedDay} weekMonday={weekMonday} workplaceId={workplaceId} />
                )}
              </section>
            );
          })
        )}
      </div>

      {/* Desktop grid */}
      <div className="hidden overflow-x-auto rounded-xl border border-border bg-surface md:block">
        <div className="grid min-w-[880px] grid-cols-[9rem_repeat(7,minmax(0,1fr))] border-b border-border text-center text-xs font-medium text-muted-foreground">
          <div className="border-r border-border px-2 py-2 text-left">People</div>
          {model.dayColumns.map((d) => (
            <div key={d} className="border-r border-border px-2 py-2 last:border-r-0">
              {dayHeading(d)}
            </div>
          ))}
        </div>

        <div className="grid min-w-[880px] grid-cols-[9rem_repeat(7,minmax(0,1fr))] border-b border-border bg-danger/5">
          <div className="border-r border-border px-2 py-2 text-left text-xs font-semibold text-danger-fg">
            Unfilled{openCount ? ` · ${openCount}` : ""}
          </div>
          {model.dayColumns.map((d) => (
            <div key={`open-${d}`} className="min-h-14 space-y-1 border-r border-border p-1.5 last:border-r-0">
              {(model.openLane[d] ?? []).map((chip) => (
                <ChipLink key={`open-${chip.shiftId}`} chip={chip} weekMonday={weekMonday} workplaceId={workplaceId} focused={focusShiftId === chip.shiftId} />
              ))}
              <EmptyCellLink date={d} weekMonday={weekMonday} workplaceId={workplaceId} />
            </div>
          ))}
        </div>

        {model.employees.length === 0 ? (
          <p className="px-3 py-8 text-center text-sm text-muted-foreground">No employees match these filters.</p>
        ) : (
          model.employees.map((row) => <EmployeeGridRow key={row.id} row={row} days={model.dayColumns} weekMonday={weekMonday} workplaceId={workplaceId} focusShiftId={focusShiftId} />)
        )}
      </div>
    </div>
  );
}

function EmployeeGridRow({
  row,
  days,
  weekMonday,
  workplaceId,
  focusShiftId,
}: {
  row: ScheduleEmployeeRow;
  days: string[];
  weekMonday: string;
  workplaceId?: string;
  focusShiftId?: string;
}) {
  return (
    <div className="grid min-w-[880px] grid-cols-[9rem_repeat(7,minmax(0,1fr))] border-b border-border last:border-b-0">
      <div className="border-r border-border px-2 py-2 text-left">
        <p className="truncate text-sm font-medium text-foreground">{row.fullName}</p>
        <p className="truncate text-[11px] text-muted-foreground">{row.roleTitle}</p>
      </div>
      {days.map((d) => {
        const chips = row.cells[d] ?? [];
        return (
          <div key={`${row.id}-${d}`} className="min-h-14 space-y-1 border-r border-border p-1.5 last:border-r-0">
            {chips.length ? (
              chips.map((chip) => (
                <ChipLink
                  key={chip.assignmentId ?? `${chip.shiftId}-${row.id}`}
                  chip={chip}
                  weekMonday={weekMonday}
                  workplaceId={workplaceId}
                  focused={focusShiftId === chip.shiftId}
                />
              ))
            ) : (
              <EmptyCellLink employeeId={row.id} date={d} weekMonday={weekMonday} workplaceId={workplaceId} />
            )}
          </div>
        );
      })}
    </div>
  );
}
