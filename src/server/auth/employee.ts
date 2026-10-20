import "server-only";
import type { Employee } from "@/lib/domain/workforce";
import type { DemoState } from "@/server/demo/state";

/**
 * Employee context is independent of Candidate and OrgMember. A person may
 * hold several employment relationships (different employers); the active one
 * is always chosen explicitly — never the first record found globally.
 */
export function employmentsFor(state: DemoState, userId: string, candidateId?: string): Employee[] {
  return (state.employees ?? []).filter((e) => e.userId === userId || (candidateId && e.candidateId === candidateId));
}

/**
 * Resolve the active employment. Returns the employment only when it is
 * unambiguous (exactly one) or explicitly selected and owned by this user.
 */
export function resolveEmployment(state: DemoState, userId: string, candidateId: string | undefined, requestedId?: string): Employee | null {
  const mine = employmentsFor(state, userId, candidateId);
  if (requestedId) return mine.find((e) => e.id === requestedId) ?? null;
  return mine.length === 1 ? mine[0]! : null;
}
