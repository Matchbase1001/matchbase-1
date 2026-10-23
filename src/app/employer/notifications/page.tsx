import type { Metadata } from "next";
import { EmployerNotificationsInbox } from "@/components/employer/notifications-inbox";
import { PageHeader } from "@/components/ui/misc";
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

  const initialSection: EmployerNotificationSection =
    requested ??
    (items.some((n) => !n.read && n.section === "workplace") && !items.some((n) => !n.read && n.section === "hiring")
      ? "workplace"
      : "hiring");

  return (
    <>
      <PageHeader
        title="Notifications"
        description="Separate inboxes for Hiring (applications, interviews, offers) and Workplace (roster, leave, pay, onboarding). Messages stay in Messages."
      />
      <EmployerNotificationsInbox items={items} initialSection={initialSection} />
    </>
  );
}
