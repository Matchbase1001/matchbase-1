import type { Requirement } from "@/lib/domain/types";
import { formatMinutes } from "@/lib/domain/time";

export interface Lever {
  key: string;
  label: string;
  description: string;
  apply: (reqs: Requirement[]) => Requirement[];
}

const update = (id: string, fn: (r: Requirement) => Requirement) => (reqs: Requirement[]) => reqs.map((r) => (r.id === id ? fn(r) : r));

/**
 * One-click "what if" adjustments derived from a job's current requirements.
 * Each lever is a pure transformation; nothing is applied to the job.
 */
export function suggestLevers(reqs: Requirement[]): Lever[] {
  const out: Lever[] = [];
  for (const r of reqs) {
    const s = r.spec;
    if (r.kind === "essential" && r.attribute !== "work_rights") {
      out.push({
        key: `${r.id}:preferred`,
        label: `Make “${r.label}” preferred`,
        description: "Candidates without it are scored lower instead of screened out.",
        apply: update(r.id, (x) => ({ ...x, kind: "preferred", weight: x.weight || 15 })),
      });
    }
    if (s.type === "time_range" && s.slot.end - s.slot.start > 120) {
      const end = s.slot.end - 120;
      out.push({
        key: `${r.id}:shorter`,
        label: `Finish ${formatMinutes(end)} instead of ${formatMinutes(s.slot.end)}`,
        description: "Shorter shift window for this requirement.",
        apply: update(r.id, (x) => (x.spec.type === "time_range" ? { ...x, spec: { ...x.spec, slot: { ...x.spec.slot, end } } } : x)),
      });
    }
    if (s.type === "numeric" && s.min !== undefined && s.min > 0) {
      const min = Math.max(0, s.min - 1);
      out.push({
        key: `${r.id}:lower`,
        label: `Accept ${min} ${s.unit ?? ""} instead of ${s.min}`.replace(/\s+/g, " "),
        description: "Lower minimum; may increase onboarding effort.",
        apply: update(r.id, (x) => (x.spec.type === "numeric" ? { ...x, spec: { ...x.spec, min } } : x)),
      });
    }
    if (s.type === "salary_range") {
      const max = Math.round(s.max * 1.05 * 100) / 100;
      out.push({
        key: `${r.id}:pay`,
        label: `Raise maximum pay 5% (to ${max})`,
        description: "Higher labour cost per hire.",
        apply: update(r.id, (x) => (x.spec.type === "salary_range" ? { ...x, spec: { ...x.spec, max } } : x)),
      });
    }
    if (s.type === "location_radius") {
      const radiusKm = s.radiusKm + 10;
      out.push({
        key: `${r.id}:radius`,
        label: `Widen commute radius to ${radiusKm} km`,
        description: "Longer commutes can affect shift reliability.",
        apply: update(r.id, (x) => (x.spec.type === "location_radius" ? { ...x, spec: { ...x.spec, radiusKm } } : x)),
      });
    }
    if (s.type === "weekly_availability" && s.minSlots > 1) {
      const minSlots = s.minSlots - 1;
      out.push({
        key: `${r.id}:slots`,
        label: `Require ${minSlots} of ${s.slots.length} shifts instead of ${s.minSlots}`,
        description: "Fewer guaranteed shifts per hire may require more hires.",
        apply: update(r.id, (x) => (x.spec.type === "weekly_availability" ? { ...x, spec: { ...x.spec, minSlots } } : x)),
      });
    }
    if (s.type === "date" && s.latest) {
      const latest = new Date(Date.parse(s.latest) + 14 * 86_400_000).toISOString().slice(0, 10);
      out.push({
        key: `${r.id}:start`,
        label: "Allow starting two weeks later",
        description: "More flexibility on start date.",
        apply: update(r.id, (x) => (x.spec.type === "date" ? { ...x, spec: { ...x.spec, latest } } : x)),
      });
    }
  }
  return out;
}
