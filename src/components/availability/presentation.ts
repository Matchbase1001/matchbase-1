import type { DayAvailability, WeeklyAvailability } from "@/lib/domain/types";
import { formatMinutes, isAllDay } from "@/lib/domain/time";

export type AvailabilityTone = "available" | "unavailable" | "unknown";

export function availabilityStatusLabel(status: DayAvailability["status"]): string {
  if (status === "available") return "Available";
  if (status === "unavailable") return "Not available";
  return "Not sure";
}

export function availabilityHoursLabel(day: DayAvailability): string {
  if (day.status !== "available") return "—";
  if (isAllDay(day)) return "All day";
  if (!day.blocks.length) return "Times not set";
  return day.blocks
    .map((block) => `${formatMinutes(block.start)} – ${block.end === null ? "Flexible finish" : formatMinutes(block.end)}`)
    .join("  ·  ");
}

export function availabilityWeekSummary(availability: WeeklyAvailability): { available: number; unavailable: number; unknown: number; text: string } {
  let available = 0;
  let unavailable = 0;
  let unknown = 0;
  for (const day of Object.values(availability.days)) {
    if (day.status === "available") available += 1;
    else if (day.status === "unavailable") unavailable += 1;
    else unknown += 1;
  }
  if (available === 0 && unavailable === 0) {
    return { available, unavailable, unknown, text: "No days confirmed yet" };
  }
  const parts: string[] = [];
  if (available) parts.push(`${available} available`);
  if (unavailable) parts.push(`${unavailable} not available`);
  if (unknown) parts.push(`${unknown} not confirmed`);
  return { available, unavailable, unknown, text: parts.join(" · ") };
}
