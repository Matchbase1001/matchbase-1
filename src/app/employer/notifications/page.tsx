import type { Metadata } from "next";
import { EmployerNotificationsInbox } from "@/components/employer/notifications-inbox";
import { PageHeader } from "@/components/ui/misc";
import { ExceptionStrip } from "@/components/shell/app-page";
import {
  employerNotificationSection,
  isEmployerInboxNotification,
  type EmployerNotificationSection,
} from "@/lib/chat/employer-notifications";
import { requireEmployer } from "@/server/auth/session";
import { listNotificationsForUser } from "@/server/queries/workplace";

export const metadata: Metadata = { title: "Notifications" };

export default async function EmployerNotificationsPage({
  searchParams,
}: {
  searchParams: Promise<{ section?: string }>;
}) {
  const ctx = await requireEmployer();
  const params = await searchParams;
  const requested = params.section === "hiring" || params.section === "workplace" ? params.section : undefined;

  const items = (await listNotificationsForUser(ctx.user.id))
    .filter((n) => isEmployerInboxNotification(n))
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
  const totalUnread = unreadHiring + unreadWorkplace;

  return (
    <>
      <PageHeader
        eyebrow={eyebrow}
        title="Notifications"
        description="Hiring covers applications and offers. Workplace covers roster, leave, and pay."
      />

      {totalUnread > 0 ? (
        <ExceptionStrip
          href={unreadWorkplace > unreadHiring ? "/employer/notifications?section=workplace" : "/employer/notifications?section=hiring"}
          linkLabel={unreadWorkplace > unreadHiring ? "Workplace inbox" : "Hiring inbox"}
        >
          <span className="font-medium">
            {totalUnread} unread
          </span>
          <span className="text-muted-foreground">
            {" "}
            · {unreadHiring} hiring · {unreadWorkplace} workplace
          </span>
        </ExceptionStrip>
      ) : null}

      <EmployerNotificationsInbox items={items} initialSection={initialSection} />
    </>
  );
}
