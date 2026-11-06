import "server-only";
import { redirect } from "next/navigation";
import { TEAMS_LOCKED_HREF, hasActiveTeamMembership, hasWorkPortalMembership } from "@/lib/products/routing";
import { listEmploymentsForUser } from "@/server/queries/workplace";

/** True only when this person has an active employment on an employer's team. */
export async function userHasActiveTeam(user: { id: string; candidateId?: string | null }): Promise<boolean> {
  const rows = await listEmploymentsForUser(user.id, { candidateId: user.candidateId ?? undefined });
  return hasActiveTeamMembership(rows.map((row) => row.status));
}

/** Direct live-team links, such as workplace chat, land back on Hiring when there is no active employment. */
export async function redirectUnlessActiveTeam(user: { id: string; candidateId?: string | null }): Promise<void> {
  if (await userHasActiveTeam(user)) return;
  redirect(user.candidateId ? TEAMS_LOCKED_HREF : "/login");
}

/** Onboarding and former workers can open My work. Live chat still uses redirectUnlessActiveTeam. */
export async function userHasWorkPortal(user: { id: string; candidateId?: string | null }): Promise<boolean> {
  const rows = await listEmploymentsForUser(user.id, { candidateId: user.candidateId ?? undefined });
  return hasWorkPortalMembership(rows.map((row) => row.status));
}

export async function redirectUnlessWorkPortal(user: { id: string; candidateId?: string | null }): Promise<void> {
  if (await userHasWorkPortal(user)) return;
  redirect(user.candidateId ? TEAMS_LOCKED_HREF : "/login");
}
