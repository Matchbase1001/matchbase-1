import "server-only";
import type { Employee } from "@/lib/domain/workforce";
import type { DemoState } from "@/server/demo/state";

/**
 * Employee context is independent of Candidate and OrgMember. A person may
 * hold several employment relationships (different employers); the active one
 * is always chosen explicitly — never the first record found globally.
 */
export function employmentsMatching(employees: Employee[], userId: string, candidateId?: string): Employee[] {
  return employees.filter((e) => e.userId === userId || (candidateId && e.candidateId === candidateId));
}

export function employmentsFor(state: DemoState, userId: string, candidateId?: string): Employee[] {
  return employmentsMatching(state.employees ?? [], userId, candidateId);
}

/**
 * Portal access check: a signed-in user with at least one employment record
 * may use the work portal WITHOUT any applicant/candidate record. Returns the
 * user's employments; empty means no portal access.
 */
export function portalEmployments(state: DemoState, userId: string): Employee[] {
  return (state.employees ?? []).filter((e) => e.userId === userId && e.status !== "ended");
}

/**
 * Resolve the active employment from an already-filtered ownership list.
 * Returns the employment only when it is unambiguous (exactly one) or
 * explicitly selected.
 */
export function resolveEmploymentFromList(mine: Employee[], requestedId?: string): Employee | null {
  if (requestedId) return mine.find((e) => e.id === requestedId) ?? null;
  return mine.length === 1 ? mine[0]! : null;
}

/**
 * Resolve the active employment. Returns the employment only when it is
 * unambiguous (exactly one) or explicitly selected and owned by this user.
 */
export function resolveEmployment(state: DemoState, userId: string, candidateId: string | undefined, requestedId?: string): Employee | null {
  return resolveEmploymentFromList(employmentsFor(state, userId, candidateId), requestedId);
}
