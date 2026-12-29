"use client";

import { useState } from "react";
import { ChevronDown, Plus, X } from "lucide-react";
import { WEEKDAYS, type DayAvailability, type Weekday, type WeeklyAvailability } from "@/lib/domain/types";
import { DAY_LABELS, fullyAvailableWeek, hm, inputToMinutes, isAllDay, isFullyAvailable, minutesToInput } from "@/lib/domain/time";
import { availabilityHoursLabel, availabilityStatusLabel, availabilityWeekSummary } from "@/components/availability/presentation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form-controls";
import { cn } from "@/lib/utils";

const STATUS: { value: DayAvailability["status"]; label: string }[] = [
  { value: "available", label: "Available" },
  { value: "unavailable", label: "Not available" },
  { value: "unknown", label: "Not sure" },
];

function toneClass(status: DayAvailability["status"], selected: boolean) {
  if (!selected) return "text-muted-foreground hover:text-foreground";
  if (status === "available") return "bg-positive-bg text-positive-fg shadow-xs";
  if (status === "unavailable") return "bg-neutral-bg text-foreground shadow-xs";
  return "bg-[#E9EEF6] text-[#3E5478] shadow-xs dark:bg-[#243149] dark:text-[#BCC9E0]";
}

function pillClass(status: DayAvailability["status"]) {
  if (status === "available") return "bg-positive-bg text-positive-fg";
  if (status === "unavailable") return "bg-neutral-bg text-muted-foreground";
  return "bg-[#E9EEF6] text-[#3E5478] dark:bg-[#243149] dark:text-[#BCC9E0]";
}

/**
 * Compact weekly availability. A blank finish is stored as no set finish.
 * Overnight ranges are rejected: a finish must be later the same day.
 */
export function AvailabilityEditor({
  value,
  onChange,
  idPrefix = "av",
  disabled,
  showHours = true,
}: {
  value: WeeklyAvailability;
  onChange: (v: WeeklyAvailability) => void;
  idPrefix?: string;
  disabled?: boolean;
  showHours?: boolean;
}) {
  const [open, setOpen] = useState<Weekday | null>(null);
  const summary = availabilityWeekSummary(value);
  const fullyAvailable = isFullyAvailable(value);
  const setDay = (d: Weekday, day: DayAvailability) => onChange({ ...value, days: { ...value.days, [d]: day } });

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {fullyAvailable ? "Available all day, every day" : summary.text}
        </p>
        <Button
          type="button"
          variant={fullyAvailable ? "primary" : "secondary"}
          size="sm"
          disabled={disabled}
          aria-pressed={fullyAvailable}
          onClick={() => onChange(fullyAvailableWeek(value))}
        >
          Fully available
        </Button>
      </div>
      <div className="overflow-hidden rounded-xl bg-surface ring-1 ring-border">
        <ul>
          {WEEKDAYS.map((d) => {
            const day = value.days[d];
            const expanded = open === d;
            const hours = availabilityHoursLabel(day);
            const invalid = day.blocks.some((block) => block.end !== null && block.end <= block.start);
            return (
              <li key={d} className="border-t border-border first:border-t-0">
                <button
                  type="button"
                  aria-expanded={expanded}
                  aria-controls={`${idPrefix}-${d}-editor`}
                  disabled={disabled}
                  onClick={() => setOpen(expanded ? null : d)}
                  className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-surface-subtle focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring disabled:hover:bg-transparent"
                >
                  <span className="w-11 shrink-0 text-sm font-semibold text-navy sm:w-28">
                    <span className="sm:hidden">{DAY_LABELS[d].short}</span>
                    <span className="hidden sm:inline">{DAY_LABELS[d].long}</span>
                  </span>
                  <span className={cn("hidden rounded-full px-2 py-0.5 text-xs font-medium sm:inline", pillClass(day.status))}>
                    {availabilityStatusLabel(day.status)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={cn("block text-xs font-medium sm:hidden", day.status === "available" ? "text-positive-fg" : "text-muted-foreground")}>
                      {availabilityStatusLabel(day.status)}
                    </span>
                    <span className={cn("block truncate text-sm", hours === "—" ? "text-muted-foreground" : "text-foreground")} title={hours}>
                      {hours}
                    </span>
                  </span>
                  {invalid ? <span className="text-xs font-medium text-danger-fg">Check times</span> : null}
                  <ChevronDown aria-hidden className={cn("size-4 shrink-0 text-muted-foreground transition-transform", expanded && "rotate-180")} />
                </button>
                {expanded ? (
                  <div id={`${idPrefix}-${d}-editor`} className="space-y-3 border-t border-border bg-surface-subtle px-3 py-3" onKeyDown={(event) => event.key === "Escape" && setOpen(null)}>
                    <div role="radiogroup" aria-label={`${DAY_LABELS[d].long} availability`} className="inline-flex max-w-full flex-wrap rounded-full bg-surface p-0.5 ring-1 ring-border">
                      {STATUS.map((status) => (
                        <button
                          key={status.value}
                          type="button"
                          role="radio"
                          aria-checked={day.status === status.value}
                          disabled={disabled}
                          onClick={() =>
                            setDay(
                              d,
                              status.value === "available"
                                ? { status: "available", blocks: day.blocks.length ? day.blocks : [{ start: hm(9), end: hm(17) }] }
                                : { status: status.value, blocks: [] },
                            )
                          }
                          className={cn("rounded-full px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-primary", toneClass(status.value, day.status === status.value))}
                        >
                          {status.label}
                        </button>
                      ))}
                    </div>
                    {day.status === "available" ? (
                      <div className="space-y-2">
                        <button
                          type="button"
                          aria-pressed={isAllDay(day)}
                          disabled={disabled}
                          onClick={() =>
                            setDay(d, isAllDay(day) ? { status: "available", blocks: [{ start: hm(9), end: hm(17) }] } : { status: "available", blocks: [{ start: 0, end: 1440 }] })
                          }
                          className={cn(
                            "rounded-full px-3 py-1 text-xs font-medium ring-1 transition-colors focus-visible:outline-2 focus-visible:outline-primary",
                            isAllDay(day) ? "bg-primary-soft text-primary ring-primary/30" : "bg-surface text-foreground ring-border hover:bg-surface",
                          )}
                        >
                          All day
                        </button>
                        {isAllDay(day) ? <p className="text-sm text-muted-foreground">Available for the whole day.</p> : null}
                        {!isAllDay(day) && day.blocks.length === 0 ? <p className="text-sm text-muted-foreground">Available, times not given.</p> : null}
                        {!isAllDay(day)
                          ? day.blocks.map((block, index) => {
                              const bad = block.end !== null && block.end <= block.start;
                              return (
                                <div key={index} className="flex flex-wrap items-center gap-2">
                                  <label className="sr-only" htmlFor={`${idPrefix}-${d}-${index}-start`}>
                                    {DAY_LABELS[d].long} start
                                  </label>
                                  <Input
                                    id={`${idPrefix}-${d}-${index}-start`}
                                    type="time"
                                    className="h-8 w-[7.25rem] bg-surface"
                                    disabled={disabled}
                                    value={minutesToInput(block.start)}
                                    onChange={(event) => {
                                      const start = inputToMinutes(event.target.value);
                                      if (start === null) return;
                                      setDay(d, { ...day, blocks: day.blocks.map((item, itemIndex) => (itemIndex === index ? { ...item, start } : item)) });
                                    }}
                                  />
                                  <span className="text-xs text-muted-foreground">to</span>
                                  {block.end === null ? (
                                    <span className="text-sm font-medium text-foreground">Flexible finish</span>
                                  ) : (
                                    <>
                                      <label className="sr-only" htmlFor={`${idPrefix}-${d}-${index}-end`}>
                                        {DAY_LABELS[d].long} finish
                                      </label>
                                      <Input
                                        id={`${idPrefix}-${d}-${index}-end`}
                                        type="time"
                                        className="h-8 w-[7.25rem] bg-surface"
                                        disabled={disabled}
                                        value={minutesToInput(block.end === 1440 ? 1439 : block.end)}
                                        aria-invalid={bad}
                                        onChange={(event) => {
                                          const end = event.target.value ? inputToMinutes(event.target.value) : null;
                                          setDay(d, { ...day, blocks: day.blocks.map((item, itemIndex) => (itemIndex === index ? { ...item, end } : item)) });
                                        }}
                                      />
                                    </>
                                  )}
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    disabled={disabled}
                                    onClick={() => {
                                      if (block.end === null) {
                                        const end = Math.min(block.start + hm(4), 1440);
                                        setDay(d, { ...day, blocks: day.blocks.map((item, itemIndex) => (itemIndex === index ? { ...item, end: end > block.start ? end : null } : item)) });
                                        return;
                                      }
                                      setDay(d, { ...day, blocks: day.blocks.map((item, itemIndex) => (itemIndex === index ? { ...item, end: null } : item)) });
                                    }}
                                  >
                                    {block.end === null ? "Set a finish" : "Flexible finish"}
                                  </Button>
                                  {bad ? <span className="text-xs text-danger-fg">Finish must be after start</span> : null}
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon-sm"
                                    disabled={disabled}
                                    aria-label={`Remove ${DAY_LABELS[d].long} time ${index + 1}`}
                                    onClick={() => setDay(d, { ...day, blocks: day.blocks.filter((_, itemIndex) => itemIndex !== index) })}
                                  >
                                    <X />
                                  </Button>
                                </div>
                              );
                            })
                          : null}
                        {!isAllDay(day) && day.blocks.length < 6 ? (
                          <Button
                            type="button"
                            variant="link"
                            size="sm"
                            className="text-xs"
                            disabled={disabled}
                            onClick={() => setDay(d, { ...day, blocks: [...day.blocks, { start: hm(17), end: hm(21) }] })}
                          >
                            <Plus /> Add another window
                          </Button>
                        ) : null}
                      </div>
                    ) : (
                      <p className="text-sm text-muted-foreground">
                        {day.status === "unknown" ? "This day stays open. An employer can ask before offering it." : "This day is closed. You will not be considered for it."}
                      </p>
                    )}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      </div>
      {showHours ? (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <label htmlFor={`${idPrefix}-min`} className="text-muted-foreground">
            Preferred hours
          </label>
          <Input
            id={`${idPrefix}-min`}
            type="number"
            min={0}
            max={80}
            className="h-8 w-16"
            disabled={disabled}
            value={value.minWeeklyHours ?? ""}
            onChange={(event) => onChange({ ...value, minWeeklyHours: event.target.value === "" ? undefined : Number(event.target.value) })}
            aria-label="Minimum hours per week"
          />
          <span className="text-muted-foreground">to</span>
          <Input
            id={`${idPrefix}-max`}
            type="number"
            min={0}
            max={80}
            className="h-8 w-16"
            disabled={disabled}
            value={value.maxWeeklyHours ?? ""}
            onChange={(event) => onChange({ ...value, maxWeeklyHours: event.target.value === "" ? undefined : Number(event.target.value) })}
            aria-label="Maximum hours per week"
          />
          <span className="text-xs text-muted-foreground">a week</span>
        </div>
      ) : null}
    </div>
  );
}

export function availabilityHasErrors(value: WeeklyAvailability): boolean {
  return WEEKDAYS.some((day) => value.days[day].blocks.some((block) => block.end !== null && block.end <= block.start));
}
