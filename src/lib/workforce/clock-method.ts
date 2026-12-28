import type { ClockKioskSettings, ClockMethod } from "@/lib/domain/types";

export const CLOCK_METHOD_LABEL: Record<ClockMethod, string> = {
  location: "Phone location (GPS) only",
  scan_or_location: "Scan the QR code, or phone location",
  scan: "Scan the QR code (required)",
};

/** The clock method that applies to someone, from their workplaces. The strictest wins. */
export function clockMethodFor(settings: ClockKioskSettings | undefined, workplaceIds: readonly string[], workplaceId?: string): ClockMethod {
  const methods = settings?.methods ?? {};
  const ids = workplaceId ? [workplaceId] : workplaceIds;
  const rank: Record<ClockMethod, number> = { location: 0, scan_or_location: 1, scan: 2 };
  let best: ClockMethod = "location";
  for (const id of ids) {
    const m = methods[id];
    if (m && rank[m] > rank[best]) best = m;
  }
  return best;
}
