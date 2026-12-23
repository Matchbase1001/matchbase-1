import type { DemoState } from "@/server/demo/state";
import type { Employee } from "@/lib/domain/workforce";

function normEmail(email: string | undefined): string {
  return (email ?? "").trim().toLowerCase();
}

/**
 * One open People card per person at an org. Match candidate/user first, then
 * email — so a manual add and an accepted invite cannot both create rows.
 * Ended employment is ignored so a later hire can open a new card.
 */
export function matchOpenTeamMember(
  employees: readonly Employee[],
  orgId: string,
  identity: { candidateId?: string; userId?: string; email?: string },
): Employee | undefined {
  const open = employees.filter((e) => e.orgId === orgId && e.status !== "ended");
  if (identity.candidateId) {
    const hit = open.find((e) => e.candidateId === identity.candidateId);
    if (hit) return hit;
  }
  if (identity.userId) {
    const hit = open.find((e) => e.userId === identity.userId);
    if (hit) return hit;
  }
  const email = normEmail(identity.email);
  if (email) return open.find((e) => normEmail(e.email) === email);
  return undefined;
}

export function findOpenEmployment(
  state: DemoState,
  orgId: string,
  identity: { candidateId?: string; userId?: string; email?: string },
): Employee | undefined {
  return matchOpenTeamMember(state.employees ?? [], orgId, identity);
}

/** Open employment for this person in one workspace. Unassigned legacy cards can be placed here. */
export function findOpenEmploymentInWorkspace(
  state: DemoState,
  orgId: string,
  workplaceId: string | undefined,
  identity: { candidateId?: string; userId?: string; email?: string },
): Employee | undefined {
  const open = (state.employees ?? []).filter((employee) => employee.orgId === orgId && employee.status !== "ended");
  const inWorkspace = workplaceId
    ? open.filter((employee) => !employee.workplaceIds.length || employee.workplaceIds.includes(workplaceId))
    : open;
  return matchOpenTeamMember(inWorkspace, orgId, identity);
}

/** Same person can hold one open card per workspace. Unassigned legacy cards still collapse. */
function workplacesOverlap(a: Employee, b: Employee): boolean {
  if (!a.workplaceIds.length || !b.workplaceIds.length) return true;
  return a.workplaceIds.some((id) => b.workplaceIds.includes(id));
}

function workspaceClusters(group: Employee[]): Employee[][] {
  const remaining = [...group];
  const clusters: Employee[][] = [];
  while (remaining.length) {
    const cluster = [remaining.shift()!];
    let grew = true;
    while (grew) {
      grew = false;
      for (let i = remaining.length - 1; i >= 0; i--) {
        if (cluster.some((item) => workplacesOverlap(item, remaining[i]!))) {
          cluster.push(remaining.splice(i, 1)[0]!);
          grew = true;
        }
      }
    }
    clusters.push(cluster);
  }
  return clusters;
}

function employmentRichness(e: Employee): number {
  let n = 0;
  if (e.candidateId) n += 8;
  if (e.userId) n += 4;
  if (e.sourceInvitationId) n += 2;
  if (e.sourceOfferId) n += 2;
  if (e.status === "active") n += 1;
  return n;
}

/** Retarget child records from a duplicate employee onto the keeper. */
function absorbEmployee(state: DemoState, keeper: Employee, dup: Employee) {
  if (keeper.id === dup.id) return;
  keeper.candidateId ??= dup.candidateId;
  keeper.userId ??= dup.userId;
  keeper.sourceInvitationId ??= dup.sourceInvitationId;
  keeper.sourceOfferId ??= dup.sourceOfferId;
  keeper.sourceApplicationId ??= dup.sourceApplicationId;
  if (!keeper.hourlyRateCents && dup.hourlyRateCents) keeper.hourlyRateCents = dup.hourlyRateCents;
  if (!keeper.availability && dup.availability) keeper.availability = dup.availability;
  if (dup.workplaceIds.length) {
    keeper.workplaceIds = [...new Set([...keeper.workplaceIds, ...dup.workplaceIds])];
  }
  keeper.updatedAt = new Date().toISOString();
  keeper.version++;

  for (const t of state.onboardingTasks ?? []) if (t.employeeId === dup.id) t.employeeId = keeper.id;
  for (const p of state.payrollProfiles ?? []) if (p.employeeId === dup.id) p.employeeId = keeper.id;
  for (const t of state.timesheets ?? []) if (t.employeeId === dup.id) t.employeeId = keeper.id;
  for (const a of state.shiftAssignments ?? []) if (a.employeeId === dup.id) a.employeeId = keeper.id;
  for (const s of state.payslips ?? []) if (s.employeeId === dup.id) s.employeeId = keeper.id;
  for (const h of state.payrollHandoffs ?? []) if (h.employeeId === dup.id) h.employeeId = keeper.id;
  for (const c of state.contracts ?? []) if (c.employeeId === dup.id) c.employeeId = keeper.id;
  for (const inv of state.employmentInvitations ?? []) if (inv.employmentId === dup.id) inv.employmentId = keeper.id;
  for (const run of state.payRuns ?? []) {
    for (const line of run.linesByEmployee) if (line.employeeId === dup.id) line.employeeId = keeper.id;
  }

  const profiles = state.payrollProfiles ?? [];
  const seen = new Set<string>();
  state.payrollProfiles = profiles.filter((p) => {
    if (p.employeeId !== keeper.id) return true;
    if (seen.has(p.employeeId)) return false;
    seen.add(p.employeeId);
    return true;
  });
}

/**
 * Collapse same-org duplicates that share email or candidateId.
 * Returns how many duplicate cards were removed.
 */
export function consolidateDuplicateEmployees(state: DemoState): number {
  const employees = state.employees ?? [];
  const groups = new Map<string, Employee[]>();
  for (const e of employees) {
    if (e.status === "ended") continue;
    const email = normEmail(e.email);
    const key = e.candidateId
      ? `cand:${e.orgId}:${e.candidateId}`
      : email
        ? `email:${e.orgId}:${email}`
        : "";
    if (!key) continue;
    const list = groups.get(key) ?? [];
    list.push(e);
    groups.set(key, list);
  }
  for (const e of employees) {
    if (e.status === "ended" || !e.candidateId) continue;
    const email = normEmail(e.email);
    if (!email) continue;
    const emailKey = `email:${e.orgId}:${email}`;
    const emailGroup = groups.get(emailKey);
    if (!emailGroup?.length) continue;
    const candKey = `cand:${e.orgId}:${e.candidateId}`;
    const candGroup = groups.get(candKey) ?? [];
    for (const other of emailGroup) {
      if (!candGroup.includes(other)) candGroup.push(other);
    }
    groups.set(candKey, candGroup);
    groups.delete(emailKey);
  }

  const removeIds = new Set<string>();
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    for (const cluster of workspaceClusters(group)) {
      if (cluster.length < 2) continue;
      const ranked = [...cluster].sort((a, b) => {
        const rich = employmentRichness(b) - employmentRichness(a);
        if (rich) return rich;
        return a.createdAt.localeCompare(b.createdAt);
      });
      const keeper = ranked[0]!;
      for (const dup of ranked.slice(1)) {
        absorbEmployee(state, keeper, dup);
        removeIds.add(dup.id);
      }
    }
  }
  if (!removeIds.size) return 0;
  state.employees = employees.filter((e) => !removeIds.has(e.id));
  return removeIds.size;
}
