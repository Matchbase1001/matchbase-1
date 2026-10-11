import type { Facts, Requirement, WeeklyAvailability } from "@/lib/domain/types";
import { emptyAvailability, hm } from "@/lib/domain/time";

export const NOW = new Date("2026-10-01T00:00:00Z");
export const at = NOW.toISOString();

export function availability(partial: Partial<WeeklyAvailability["days"]>): WeeklyAvailability {
  const av = emptyAvailability("Australia/Sydney");
  return { ...av, days: { ...av.days, ...partial } };
}

export const sat = (start: number, end: number | null) => ({ status: "available" as const, blocks: [{ start, end }] });

export function req(partial: Partial<Requirement> & Pick<Requirement, "spec" | "attribute">): Requirement {
  return {
    id: partial.id ?? `r-${Math.random().toString(36).slice(2, 7)}`,
    label: partial.label ?? "Requirement",
    kind: partial.kind ?? "essential",
    weight: partial.weight ?? 0,
    order: partial.order ?? 0,
    ...partial,
  };
}

export const saturdayEvening = req({
  id: "sat-eve",
  label: "Saturday availability until 8 PM",
  attribute: "availability",
  spec: { type: "time_range", slot: { day: "sat", start: hm(12), end: hm(20) } },
});

export function facts(f: Facts): Facts {
  return f;
}

export { hm };
