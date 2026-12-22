import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { NotificationsInbox } from "@/components/candidate/notifications-inbox";
import { PageHeader } from "@/components/ui/misc";
import { candidateNotificationSection, type CandidateNotificationSection } from "@/lib/chat/candidate-notifications";
import { userHasActiveTeam } from "@/server/auth/candidate-teams";
import { getSessionUser } from "@/server/auth/session";
import { TEAMS_LOCKED_HREF } from "@/lib/products/routing";
import { betaNotificationVisible, isBetaMode, preferencesHrefBlocked, verifyHrefBlocked } from "@/server/beta/mode";
import { dataMode } from "@/server/db/mode";
import { db } from "@/server/demo/store";
import { listNotificationsForUser } from "@/server/queries/workplace";

export const metadata: Metadata = { title: "Notifications" };

export default async function CandidateNotificationsPage({
  searchParams,
}: {
  searchParams: Promise<{ section?: string }>;
}) {
  const session = await getSessionUser();
  if (!session) redirect("/login");
  const params = await searchParams;
  const requested = params.section === "my_job" || params.section === "job_search" ? params.section : undefined;
  const teamsUnlocked = await userHasActiveTeam(session.user);
  if (requested === "my_job" && !teamsUnlocked) redirect(TEAMS_LOCKED_HREF);

  const beta = await isBetaMode();
  const notifications = dataMode() === "supabase" ? await listNotificationsForUser(session.user.id) : db().notifications.filter((n) => n.userId === session.user.id);
  const items = notifications
    .filter((n) => betaNotificationVisible(n.sourceKey, beta))
    .map((n) => {
      const section = candidateNotificationSection(n);
      return {
        id: n.id,
        kind: n.kind,
        title: n.title,
        body: n.body,
        href: verifyHrefBlocked(n.href, beta) || preferencesHrefBlocked(n.href, beta) ? undefined : n.href,
        section,
        createdAt: n.createdAt,
        read: !!n.readAt,
      };
    });

  const initialSection: CandidateNotificationSection =
    requested ??
    (teamsUnlocked && items.some((n) => !n.read && n.section === "my_job") && !items.some((n) => !n.read && n.section === "job_search")
      ? "my_job"
      : "job_search");

  return (
    <>
      <PageHeader
        eyebrow="Inbox"
        title="Stay on top of it"
        description="Separate feeds for Job Search (applications, interviews, offers) and My Job (shifts, roster, pay, team)."
      />
      <NotificationsInbox items={items} initialSection={initialSection} />
    </>
  );
}
