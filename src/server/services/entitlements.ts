import type { DemoState } from "@/server/demo/state";

/**
 * Candidate-owned entitlements, read only from server records. A client can
 * never supply a paid flag: priority is granted from these rows and removed
 * the moment the entitlement ends, is cancelled or refunded.
 */
export function hasActivePlus(state: DemoState, userId: string, nowIso = new Date().toISOString()): boolean {
  const rows = state.userEntitlements ?? [];
  return rows.some((e) => e.userId === userId && e.kind === "plus" && e.status === "active" && e.startsAt <= nowIso && (!e.endsAt || e.endsAt > nowIso));
}
