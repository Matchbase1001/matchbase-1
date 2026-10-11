import type { AvailabilitySlot, WeeklyAvailability } from "@/lib/domain/types";
import { WEEKDAYS } from "@/lib/domain/types";
import { DAY_LABELS, formatMinutes, formatSlot } from "@/lib/domain/time";
import { cn } from "@/lib/utils";

const START = 6 * 60;
const END = 24 * 60;
const pos = (m: number) => `${(Math.max(0, Math.min(END, m) - START) / (END - START)) * 100}%`;

/** Read-only weekly availability with required slots overlaid. Open-ended blocks fade out to show the missing finish time. */
export function AvailabilityView({ availability, highlight = [] }: { availability: WeeklyAvailability; highlight?: AvailabilitySlot[] }) {
  return (
    <div>
      <div className="mb-1 ml-12 flex justify-between text-[10px] text-muted-foreground" aria-hidden>
        {[6, 9, 12, 15, 18, 21, 24].map((h) => (
          <span key={h}>{h === 24 ? "12a" : h === 12 ? "12p" : h > 12 ? `${h - 12}p` : `${h}a`}</span>
        ))}
      </div>
      <ul className="space-y-1.5">
        {WEEKDAYS.map((d) => {
          const day = availability.days[d];
          const label =
            day.status === "unknown"
              ? "not provided"
              : day.status === "unavailable"
                ? "unavailable"
                : day.blocks.length
                  ? day.blocks.map((b) => `${formatMinutes(b.start)}–${b.end === null ? "no finish time" : formatMinutes(b.end)}`).join(", ")
                  : "available, times not given";
          return (
            <li key={d} className="flex items-center gap-2">
              <span className="w-10 text-xs font-medium text-muted-foreground">{DAY_LABELS[d].short}</span>
              <div
                className={cn(
                  "relative h-5 flex-1 overflow-hidden rounded",
                  day.status === "unknown" ? "bg-[repeating-linear-gradient(45deg,var(--neutral-bg),var(--neutral-bg)_4px,transparent_4px,transparent_8px)]" : "bg-neutral-bg",
                )}
                role="img"
                aria-label={`${DAY_LABELS[d].long}: ${label}`}
              >
                {day.status === "available" && day.blocks.length === 0 ? <span className="absolute inset-0 bg-intelligence/25" /> : null}
                {day.blocks.map((b, i) => (
                  <span
                    key={i}
                    className={cn("absolute inset-y-0.5 rounded-sm", b.end === null ? "bg-gradient-to-r from-intelligence to-intelligence/0" : "bg-intelligence")}
                    style={{ left: pos(b.start), width: `calc(${pos(b.end ?? END)} - ${pos(b.start)})` }}
                  />
                ))}
                {highlight
                  .filter((h) => h.day === d)
                  .map((h, i) => (
                    <span
                      key={`h${i}`}
                      className="absolute inset-y-0 rounded-sm border-2 border-navy dark:border-white"
                      style={{ left: pos(h.start), width: `calc(${pos(h.end)} - ${pos(h.start)})` }}
                      title={`Required: ${formatSlot(h)}`}
                    />
                  ))}
              </div>
            </li>
          );
        })}
      </ul>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm bg-intelligence" /> Available
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm bg-gradient-to-r from-intelligence to-intelligence/0" /> No finish time given
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm border-2 border-navy dark:border-white" /> Required shift
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm bg-[repeating-linear-gradient(45deg,var(--neutral-fg),var(--neutral-fg)_1px,transparent_1px,transparent_3px)]" /> Not provided
        </span>
      </div>
      {availability.confirmations.length ? (
        <ul className="mt-3 space-y-1 text-xs">
          {availability.confirmations.map((c, i) => (
            <li key={i} className={c.available ? "text-positive-fg" : "text-danger-fg"}>
              {c.available ? "Confirmed available" : "Confirmed unavailable"} {formatSlot(c)} (candidate clarification)
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
