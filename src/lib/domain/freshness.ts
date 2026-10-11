export type Freshness = "fresh" | "ageing" | "stale";

export const FRESHNESS_THRESHOLDS_DAYS = { availability: { ageing: 30, stale: 60 }, salary: { ageing: 60, stale: 120 }, profile: { ageing: 90, stale: 180 } } as const;

/**
 * Old information is not assumed to be wrong — it is flagged as needing
 * confirmation so recruiters know how much to rely on it.
 */
export function freshness(updatedAt: string, kind: keyof typeof FRESHNESS_THRESHOLDS_DAYS, now: Date = new Date()): { status: Freshness; days: number; label: string } {
  const days = Math.max(0, Math.floor((now.getTime() - new Date(updatedAt).getTime()) / 86_400_000));
  const t = FRESHNESS_THRESHOLDS_DAYS[kind];
  const status: Freshness = days >= t.stale ? "stale" : days >= t.ageing ? "ageing" : "fresh";
  const when = days === 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
  return {
    status,
    days,
    label: status === "stale" ? `Updated ${when} — needs confirmation` : `Updated ${when}`,
  };
}
