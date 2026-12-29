import type { AvailabilitySlot, WeeklyAvailability } from "@/lib/domain/types";
import { WEEKDAYS } from "@/lib/domain/types";
import { DAY_LABELS, formatMinutes, formatSlot } from "@/lib/domain/time";
import { availabilityHoursLabel, availabilityStatusLabel, availabilityWeekSummary } from "@/components/availability/presentation";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

function pillClass(tone: "available" | "unavailable" | "unknown") {
  if (tone === "available") return "bg-positive-bg text-positive-fg";
  if (tone === "unavailable") return "bg-neutral-bg text-muted-foreground";
  return "bg-[#E9EEF6] text-[#3E5478] dark:bg-[#243149] dark:text-[#BCC9E0]";
}

/** Read-only week. Required shifts stay visible beside the day they fall on. */
export function AvailabilityView({ availability, highlight = [] }: { availability: WeeklyAvailability; highlight?: AvailabilitySlot[] }) {
  const summary = availabilityWeekSummary(availability);
  const hours =
    availability.minWeeklyHours !== undefined || availability.maxWeeklyHours !== undefined
      ? `${availability.minWeeklyHours ?? "—"}–${availability.maxWeeklyHours ?? "—"} hours a week preferred`
      : null;

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">{summary.text}</p>
      <ul className="overflow-hidden rounded-xl bg-surface ring-1 ring-border">
        {WEEKDAYS.map((day) => {
          const entry = availability.days[day];
          const hoursLabel = availabilityHoursLabel(entry);
          const required = highlight.filter((slot) => slot.day === day);
          return (
            <li key={day} className="flex flex-col gap-2 border-t border-border px-3 py-2.5 first:border-t-0 sm:flex-row sm:items-center sm:gap-3">
              <span className="w-11 shrink-0 text-sm font-semibold text-navy sm:w-28">
                <span className="sm:hidden">{DAY_LABELS[day].short}</span>
                <span className="hidden sm:inline">{DAY_LABELS[day].long}</span>
              </span>
              <span className={cn("w-fit rounded-full px-2 py-0.5 text-xs font-medium", pillClass(entry.status))}>{availabilityStatusLabel(entry.status)}</span>
              <span className={cn("min-w-0 flex-1 text-sm", hoursLabel === "—" ? "text-muted-foreground" : "text-foreground")}>{hoursLabel}</span>
              {required.length ? (
                <ul className="flex flex-wrap gap-1.5">
                  {required.map((slot, index) => (
                    <li key={index}>
                      <Badge tone="navy" title={`Required: ${formatSlot(slot)}`}>
                        Needs {formatMinutes(slot.start)} – {formatMinutes(slot.end)}
                      </Badge>
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          );
        })}
      </ul>
      {hours ? <p className="text-xs text-muted-foreground">{hours}</p> : null}
      {highlight.length ? (
        <div className="rounded-lg bg-surface-subtle px-3 py-2.5 text-sm">
          <p className="font-medium">Required for this role</p>
          <ul className="mt-1.5 list-disc space-y-1 pl-5 text-muted-foreground">
            {highlight.map((slot, index) => (
              <li key={index}>{formatSlot(slot)}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {availability.confirmations.length ? (
        <ul className="space-y-1 text-xs">
          {availability.confirmations.map((confirmation, index) => (
            <li key={index} className={confirmation.available ? "text-positive-fg" : "text-danger-fg"}>
              {confirmation.available ? "Confirmed available" : "Confirmed unavailable"} {formatSlot(confirmation)}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
