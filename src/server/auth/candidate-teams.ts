import "server-only";
import { redirect } from "next/navigation";
import { TEAMS_LOCKED_HREF, hasActiveTeamMembership } from "@/lib/products/routing";
import { listEmploymentsForUser } from "@/server/queries/workplace";

/** True only when this person has an active employment on an employer's team. */
export async function userHasActiveTeam(user: { id: string; candidateId?: string | null }): Promise<boolean> {
  const rows = await listEmploymentsForUser(user.id, { candidateId: user.candidateId ?? undefined });
  return hasActiveTeamMembership(rows.map((row) => row.status));
}

/** Direct Teams links land back on Hiring with the locked explanation. */
export async function redirectUnlessActiveTeam(user: { id: string; candidateId?: string | null }): Promise<void> {
  if (await userHasActiveTeam(user)) return;
  redirect(user.candidateId ? TEAMS_LOCKED_HREF : "/login");
}
