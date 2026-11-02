import type { Metadata } from "next";
import { EmployerNotificationsInbox } from "@/components/employer/notifications-inbox";
import { PageHeader } from "@/components/ui/misc";
import { MetricTile, MetricTileGrid } from "@/components/shell/app-page";
import {
  employerNotificationSection,
  isEmployerInboxNotification,
  type EmployerNotificationSection,
} from "@/lib/chat/employer-notifications";
import { requireEmployer } from "@/server/auth/session";
import { db } from "@/server/demo/store";

export const metadata: Metadata = { title: "Notifications" };

export default async function EmployerNotificationsPage({
  searchParams,
}: {
  searchParams: Promise<{ section?: string }>;
}) {
  const ctx = await requireEmployer();
  const params = await searchParams;
  const requested = params.section === "hiring" || params.section === "workplace" ? params.section : undefined;

  const items = db()
    .notifications.filter((n) => n.userId === ctx.user.id && isEmployerInboxNotification(n))
    .map((n) => ({
      id: n.id,
      kind: n.kind,
      title: n.title,
      body: n.body,
      href: n.href,
      section: (n.section === "hiring" || n.section === "workplace" ? n.section : employerNotificationSection(n)) as EmployerNotificationSection,
      actionRequired: !!n.actionRequired,
      createdAt: n.createdAt,
      read: !!n.readAt,
    }));

  const unreadHiring = items.filter((n) => !n.read && n.section === "hiring").length;
  const unreadWorkplace = items.filter((n) => !n.read && n.section === "workplace").length;

  const initialSection: EmployerNotificationSection =
    requested ??
    (unreadWorkplace > 0 && unreadHiring === 0 ? "workplace" : "hiring");

  const eyebrow = requested === "hiring" ? "Hiring" : requested === "workplace" ? "Workplace" : "Inbox";

  return (
    <>
      <PageHeader
        eyebrow={eyebrow}
        title="What needs you next"
        description="Hiring covers applications, interviews, and offers. Workplace covers roster, leave, pay, and onboarding. Chats stay in Messages."
      />

      <MetricTileGrid className="xl:grid-cols-2">
        <MetricTile
          href="/employer/notifications?section=hiring"
          label="Unread hiring"
          value={unreadHiring}
          sub="Applications & offers"
          alert={unreadHiring > 0}
        />
        <MetricTile
          href="/employer/notifications?section=workplace"
          label="Unread workplace"
          value={unreadWorkplace}
          sub="Roster, leave & pay"
          alert={unreadWorkplace > 0}
        />
      </MetricTileGrid>

      <EmployerNotificationsInbox items={items} initialSection={initialSection} />
    </>
  );
}
