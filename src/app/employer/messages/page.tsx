import type { Metadata } from "next";
import { MessagesInbox, type InboxChat } from "@/components/candidate/messages-inbox";
import { PageHeader } from "@/components/ui/misc";
import { ExceptionStrip, SurfaceSection } from "@/components/shell/app-page";
import { isConversationUnreadForEmployer } from "@/lib/chat/inbox";
import { messagePreview } from "@/lib/chat/message";
import { relativeTime } from "@/lib/utils";
import { requireEmployer, canSeeJob } from "@/server/auth/session";
import { listConversations } from "@/server/services/chat";
import { loadHiringChatContext, loadProfileNames } from "@/server/queries/messaging-auth";

export const metadata: Metadata = { title: "Messages" };

export default async function EmployerMessagesPage() {
  const ctx = await requireEmployer("applications:view");
  const chats = (await listConversations({ orgId: ctx.org.id })).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  const senderNames = await loadProfileNames(
    chats.flatMap((c) => {
      const last = c.messages[c.messages.length - 1];
      return last ? [last.senderUserId] : [];
    }),
  );
  const inbox: InboxChat[] = [];
  for (const c of chats) {
    const chatCtx = await loadHiringChatContext(c.orgId, c.candidateId);
    if (!chatCtx || !canSeeJob(ctx, chatCtx.job ?? undefined)) continue;
    const last = c.messages[c.messages.length - 1];
    const name = chatCtx.candidate.preferredName || chatCtx.candidate.fullName;
    const orgMemberIds = new Set(chatCtx.orgMemberUserIds);
    const unread = isConversationUnreadForEmployer(c, orgMemberIds);
    const lastFromCandidate = last && !orgMemberIds.has(last.senderUserId);
    inbox.push({
      id: c.id,
      title: name,
      avatarUrl: chatCtx.candidate.photo
        ? `/employer/candidates/${chatCtx.application.id}/photo?v=${encodeURIComponent(chatCtx.candidate.photo.uploadedAt)}`
        : undefined,
      subtitle: chatCtx.job?.title ?? "Application",
      href: `/employer/candidates/${chatCtx.application.id}/chat`,
      preview: messagePreview(last),
      updatedLabel: relativeTime(c.updatedAt),
      unread,
      starred: !!c.employerStarred,
      hasMessages: c.messages.length > 0,
      lastSenderName: lastFromCandidate ? name : last ? (senderNames.get(last.senderUserId) ?? ctx.user.name) : undefined,
    });
  }

  const unreadCount = inbox.filter((c) => c.unread).length;

  return (
    <>
      <PageHeader
        eyebrow="Hiring"
        title="Messages"
        description="One thread per application. Team chat lives under Matchbase Teams → Messages."
      />

      {unreadCount > 0 ? (
        <ExceptionStrip href="/employer/messages/team" linkLabel="Team messages">
          <span className="font-medium">
            {unreadCount} unread hiring chat{unreadCount === 1 ? "" : "s"}
          </span>
          <span className="text-muted-foreground"> — need the floor? Team messages are next door.</span>
        </ExceptionStrip>
      ) : null}

      <SurfaceSection description="Star threads you care about; unread floats to the top.">
        <MessagesInbox
          chats={inbox}
          heading="Chats by candidate"
          emptyMessage="No chats yet. Open a candidate application and start a conversation from Message."
        />
      </SurfaceSection>
    </>
  );
}
