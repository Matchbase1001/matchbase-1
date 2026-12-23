import type { Employee, EmployeeStatus } from "@/lib/domain/workforce";

export const ACTIVE_WORKPLACE_COOKIE = "mf-active-employment";

/** Workplaces the person can enter today. Ended and inactive records stay historical. */
export function isLiveWorkplace(status: EmployeeStatus): boolean {
  return status === "active" || status === "onboarding" || status === "pending";
}

/**
 * A schedule already on the employment counts as submitted, including records
 * saved before availabilitySubmittedAt existed. A blank employment does not.
 */
export function workplaceAvailabilityReady(employee: { availability?: unknown; availabilitySubmittedAt?: string }): boolean {
  return Boolean(employee.availabilitySubmittedAt) || Boolean(employee.availability);
}

export function chooseWorkplace(
  mine: readonly Employee[],
  requestedId?: string,
  rememberedId?: string,
): { employee: Employee | null; needsChoice: boolean; live: Employee[] } {
  const live = mine.filter((employment) => isLiveWorkplace(employment.status));
  if (requestedId) {
    const found = mine.find((employment) => employment.id === requestedId);
    if (found) return { employee: found, needsChoice: false, live };
  }
  // More than one live membership: ask which store/job to enter. A remembered
  // employment is only a hint for the chooser, not a skip.
  if (live.length > 1) return { employee: null, needsChoice: true, live };
  const remembered = rememberedId ? live.find((employment) => employment.id === rememberedId) : undefined;
  if (remembered) return { employee: remembered, needsChoice: false, live };
  if (live.length === 1) return { employee: live[0]!, needsChoice: false, live };
  if (live.length === 0 && mine.length === 1) return { employee: mine[0]!, needsChoice: false, live };
  return { employee: null, needsChoice: live.length > 1, live };
}
