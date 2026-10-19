"use client";

import { Plus, X } from "lucide-react";
import { WEEKDAYS, type DayAvailability, type Weekday, type WeeklyAvailability } from "@/lib/domain/types";
import { DAY_LABELS, hm, inputToMinutes, isAllDay, minutesToInput } from "@/lib/domain/time";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form-controls";
import { Checkbox } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

const STATUS: { value: DayAvailability["status"]; label: string }[] = [
  { value: "available", label: "Available" },
  { value: "unavailable", label: "Not available" },
  { value: "unknown", label: "Not sure" },
];

/**
 * Weekly availability input. A blank finish time is allowed and stored as
 * "no set finish" so employers ask instead of guessing.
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
  const setDay = (d: Weekday, day: DayAvailability) => onChange({ ...value, days: { ...value.days, [d]: day } });

  return (
    <div className="space-y-3">
      <div className="@container divide-y divide-border rounded-lg border border-border">
        {WEEKDAYS.map((d) => {
          const day = value.days[d];
          return (
            <div key={d} className="flex flex-col gap-2 p-3 @3xl:flex-row @3xl:items-start">
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 @3xl:w-[22rem] @3xl:shrink-0">
                <span className="w-24 text-sm font-medium" id={`${idPrefix}-${d}-label`}>
                  {DAY_LABELS[d].long}
                </span>
                <div role="radiogroup" aria-labelledby={`${idPrefix}-${d}-label`} className="inline-flex rounded-md border border-border p-0.5">
                  {STATUS.map((s) => (
                    <button
                      key={s.value}
                      type="button"
                      role="radio"
                      aria-checked={day.status === s.value}
                      disabled={disabled}
                      onClick={() =>
                        setDay(d, s.value === "available" ? { status: "available", blocks: day.blocks.length ? day.blocks : [{ start: hm(9), end: hm(17) }] } : { status: s.value, blocks: [] })
                      }
                      className={cn(
                        "rounded px-2 py-1 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-primary",
                        day.status === s.value
                          ? s.value === "available"
                            ? "bg-positive-bg text-positive-fg"
                            : s.value === "unavailable"
                              ? "bg-neutral-bg text-foreground"
                              : "bg-warning-bg text-warning-fg"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>
              {day.status === "available" ? (
                <div className="flex flex-1 flex-col gap-2">
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={isAllDay(day)}
                      disabled={disabled}
                      onCheckedChange={(checked) =>
                        setDay(d, checked === true ? { status: "available", blocks: [{ start: 0, end: 1440 }] } : { status: "available", blocks: [{ start: hm(9), end: hm(17) }] })
                      }
                      aria-label={`Available all day on ${DAY_LABELS[d].long}`}
                    />
                    Available all day
                  </label>
                  {isAllDay(day) ? <p className="text-xs text-muted-foreground">Fully available this day, including every shift.</p> : null}
                  {!isAllDay(day) && day.blocks.length === 0 ? <p className="text-xs text-muted-foreground">Available, times not given.</p> : null}
                  {!isAllDay(day) &&
                    day.blocks.map((b, i) => (
                      <div key={i} className="flex flex-wrap items-center gap-2">
                        <label className="sr-only" htmlFor={`${idPrefix}-${d}-${i}-start`}>
                          {DAY_LABELS[d].long} start time
                        </label>
                        <Input
                          id={`${idPrefix}-${d}-${i}-start`}
                          type="time"
                          className="h-8 w-32"
                          disabled={disabled}
                          value={minutesToInput(b.start)}
                          onChange={(e) => {
                            const start = inputToMinutes(e.target.value);
                            if (start === null) return;
                            setDay(d, { ...day, blocks: day.blocks.map((x, j) => (j === i ? { ...x, start } : x)) });
                          }}
                        />
                        <span className="text-xs text-muted-foreground">to</span>
                        <label className="sr-only" htmlFor={`${idPrefix}-${d}-${i}-end`}>
                          {DAY_LABELS[d].long} finish time (optional)
                        </label>
                        <Input
                          id={`${idPrefix}-${d}-${i}-end`}
                          type="time"
                          className="h-8 w-32"
                          disabled={disabled}
                          value={b.end === null ? "" : minutesToInput(b.end === 1440 ? 1439 : b.end)}
                          aria-invalid={b.end !== null && b.end <= b.start}
                          onChange={(e) => {
                            const end = e.target.value ? inputToMinutes(e.target.value) : null;
                            setDay(d, { ...day, blocks: day.blocks.map((x, j) => (j === i ? { ...x, end } : x)) });
                          }}
                        />
                        {b.end === null ? (
                          <span className="text-xs text-warning-fg">No set finish</span>
                        ) : b.end <= b.start ? (
                          <span className="text-xs text-danger-fg">Finish must be after start</span>
                        ) : null}
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          disabled={disabled}
                          aria-label={`Remove ${DAY_LABELS[d].long} time ${i + 1}`}
                          onClick={() => setDay(d, { ...day, blocks: day.blocks.filter((_, j) => j !== i) })}
                        >
                          <X />
                        </Button>
                      </div>
                    ))}
                  {!isAllDay(day) && day.blocks.length < 4 ? (
                    <Button
                      type="button"
                      variant="link"
                      size="sm"
                      className="self-start text-xs"
                      disabled={disabled}
                      onClick={() => setDay(d, { ...day, blocks: [...day.blocks, { start: hm(17), end: hm(21) }] })}
                    >
                      <Plus /> Add times
                    </Button>
                  ) : null}
                </div>
              ) : (
                <p className="flex-1 text-xs text-muted-foreground @3xl:self-center">
                  {day.status === "unknown" ? "Employers may ask you about this day." : "You won't be considered for shifts on this day."}
                </p>
              )}
            </div>
          );
        })}
      </div>
      {showHours ? (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <label htmlFor={`${idPrefix}-min`}>Preferred hours per week</label>
          <Input
            id={`${idPrefix}-min`}
            type="number"
            min={0}
            max={80}
            className="h-8 w-20"
            disabled={disabled}
            value={value.minWeeklyHours ?? ""}
            onChange={(e) => onChange({ ...value, minWeeklyHours: e.target.value === "" ? undefined : Number(e.target.value) })}
            aria-label="Minimum hours per week"
          />
          <span className="text-muted-foreground">to</span>
          <Input
            id={`${idPrefix}-max`}
            type="number"
            min={0}
            max={80}
            className="h-8 w-20"
            disabled={disabled}
            value={value.maxWeeklyHours ?? ""}
            onChange={(e) => onChange({ ...value, maxWeeklyHours: e.target.value === "" ? undefined : Number(e.target.value) })}
            aria-label="Maximum hours per week"
          />
        </div>
      ) : null}
    </div>
  );
}

export function availabilityHasErrors(v: WeeklyAvailability): boolean {
  return WEEKDAYS.some((d) => v.days[d].blocks.some((b) => b.end !== null && b.end <= b.start));
}
