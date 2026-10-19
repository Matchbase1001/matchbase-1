import type { AvailabilitySlot, WeeklyAvailability } from "@/lib/domain/types";
import { WEEKDAYS } from "@/lib/domain/types";
import { DAY_LABELS, formatMinutes, formatSlot, isAllDay } from "@/lib/domain/time";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

function daySummary(day: WeeklyAvailability["days"][keyof WeeklyAvailability["days"]]): { text: string; tone: "available" | "unavailable" | "unknown" } {
  if (day.status === "unknown") return { text: "Not provided", tone: "unknown" };
  if (day.status === "unavailable") return { text: "Unavailable", tone: "unavailable" };
  if (!day.blocks.length) return { text: "Available (times not given)", tone: "available" };
  if (isAllDay(day)) return { text: "Available all day", tone: "available" };
  return {
    text: day.blocks.map((b) => `${formatMinutes(b.start)} – ${b.end === null ? "open-ended" : formatMinutes(b.end)}`).join(", "),
    tone: "available",
  };
}

/** Simple weekday list of availability, with required shifts called out in plain language. */
export function AvailabilityView({ availability, highlight = [] }: { availability: WeeklyAvailability; highlight?: AvailabilitySlot[] }) {
  return (
    <div className="space-y-4">
      <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border">
        {WEEKDAYS.map((d) => {
          const summary = daySummary(availability.days[d]);
          const required = highlight.filter((h) => h.day === d);
          return (
            <li key={d} className="flex flex-col gap-1.5 px-4 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
              <span className="w-24 shrink-0 text-sm font-medium">{DAY_LABELS[d].long}</span>
              <div className="min-w-0 flex-1 space-y-1.5">
                <p
                  className={cn(
                    "text-sm",
                    summary.tone === "available" && "text-foreground",
                    summary.tone === "unavailable" && "text-muted-foreground",
                    summary.tone === "unknown" && "text-muted-foreground italic",
                  )}
                >
                  {summary.text}
                </p>
                {required.length ? (
                  <ul className="flex flex-wrap gap-1.5">
                    {required.map((h, i) => (
                      <li key={i}>
                        <Badge tone="navy" title={`Required: ${formatSlot(h)}`}>
                          Needs {formatMinutes(h.start)} – {formatMinutes(h.end)}
                        </Badge>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>

      {highlight.length ? (
        <div className="rounded-lg bg-surface-subtle px-4 py-3 text-sm">
          <p className="font-medium">Required for this role</p>
          <ul className="mt-1.5 list-disc space-y-1 pl-5 text-muted-foreground">
            {highlight.map((h, i) => (
              <li key={i}>{formatSlot(h)}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {availability.confirmations.length ? (
        <ul className="space-y-1 text-xs">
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
