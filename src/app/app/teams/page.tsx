import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { orgProductEntitlements, productsAvailableToMember } from "@/lib/products/access";
import { TEAMS_RESPONSIBILITY_PREF_KEY } from "@/lib/products/types";
import { PRODUCT_HOME, TEAMS_LOCKED_HREF, TEAMS_MANAGE_HOME, TEAMS_MY_WORK_HOME, hasWorkPortalMembership } from "@/lib/products/routing";
import { getEmployerContext, getSessionUser } from "@/server/auth/session";
import { listEmploymentsForUser } from "@/server/queries/workplace";

/** Teams entry reads the session cookie and is never a static page. */
export const dynamic = "force-dynamic";

/**
 * Authenticated Matchbase Teams entry. Public marketing lives at /teams.
 * - Employees without manage authority → My work
 * - Manage-only members → Manage team home
 * - Both → last responsibility preference, defaulting to My work when employed
 */
export default async function AppTeamsEntryPage() {
  const session = await getSessionUser();
  if (!session) redirect("/login");

  const jar = await cookies();
  const responsibilityPref = jar.get(TEAMS_RESPONSIBILITY_PREF_KEY)?.value;

  const ctx = await getEmployerContext();
  let availableManage = false;
  let entitlementsTeams = true;

  if (ctx) {
    const entitlements = orgProductEntitlements(ctx.org);
    entitlementsTeams = entitlements.teams;
    const available = productsAvailableToMember({ entitlements, permissions: ctx.access.permissions });
    availableManage = available.includes("teams");

    if (!entitlements.teams) {
      if (available.includes("hiring") || entitlements.hiring) redirect(PRODUCT_HOME.hiring);
      redirect("/employer/settings");
    }
  }

  const employments = await listEmploymentsForUser(session.user.id, { candidateId: session.user.candidateId });
  const hasMyWork = hasWorkPortalMembership(employments.map((e) => e.status)) && entitlementsTeams;

  if (hasMyWork && availableManage) {
    if (responsibilityPref === "manage") redirect(TEAMS_MANAGE_HOME);
    redirect(TEAMS_MY_WORK_HOME);
  }
  if (hasMyWork) redirect(TEAMS_MY_WORK_HOME);
  if (availableManage) redirect(TEAMS_MANAGE_HOME);

  if (session.user.candidateId) redirect(TEAMS_LOCKED_HREF);
  redirect("/login");
}
