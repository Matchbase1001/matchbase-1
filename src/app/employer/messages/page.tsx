import type { Metadata } from "next";
import Link from "next/link";
import { MessagesInbox, type InboxChat } from "@/components/candidate/messages-inbox";
import { PageHeader } from "@/components/ui/misc";
import { isConversationUnreadForEmployer } from "@/lib/chat/inbox";
import { messagePreview } from "@/lib/chat/message";
import { relativeTime } from "@/lib/utils";
import { requireEmployer, canSeeJob } from "@/server/auth/session";
import { db } from "@/server/demo/store";
import { listConversations } from "@/server/services/chat";
import { candidateName, userName } from "@/server/queries/employer";

export const metadata: Metadata = { title: "Messages" };

export default async function EmployerMessagesPage() {
  const ctx = await requireEmployer("applications:view");
  const state = db();
  const orgMemberIds = new Set(state.members.filter((m) => m.orgId === ctx.org.id).map((m) => m.userId));
  const chats = listConversations()
    .filter((c) => c.orgId === ctx.org.id)
    .filter((c) => {
      const app = state.applications
        .filter((a) => a.orgId === c.orgId && a.candidateId === c.candidateId)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
      if (!app) return false;
      return canSeeJob(ctx, state.jobs.find((j) => j.id === app.jobId));
    })
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  const inbox: InboxChat[] = chats.map((c) => {
    const last = c.messages[c.messages.length - 1];
    const app = state.applications
      .filter((a) => a.orgId === c.orgId && a.candidateId === c.candidateId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]!;
    const jobTitle = state.jobs.find((j) => j.id === app.jobId)?.title ?? "Application";
    const name = candidateName(c.candidateId);
    const cand = state.candidates.find((x) => x.id === c.candidateId);
    const unread = isConversationUnreadForEmployer(c, orgMemberIds);
    const lastFromCandidate = last && !orgMemberIds.has(last.senderUserId);
    return {
      id: c.id,
      title: name,
      avatarUrl: cand?.photo ? `/employer/candidates/${app.id}/photo?v=${encodeURIComponent(cand.photo.uploadedAt)}` : undefined,
      subtitle: jobTitle,
      href: `/employer/candidates/${app.id}/chat`,
      preview: messagePreview(last),
      updatedLabel: relativeTime(c.updatedAt),
      unread,
      starred: !!c.employerStarred,
      hasMessages: c.messages.length > 0,
      lastSenderName: lastFromCandidate ? name : last ? userName(last.senderUserId) : undefined,
    };
  });

  return (
    <>
      <PageHeader title="Messages" description="Hiring chats with candidates — unread, starred, and read. Chats with your team live under Workplace → Messages." />
      <p className="mb-4 text-sm text-muted-foreground">
        Looking for your team? <Link href="/employer/messages/team" className="font-medium text-primary hover:underline">Team messages</Link> live in the Workplace workspace.
      </p>
      <MessagesInbox
        chats={inbox}
        heading="Chats by candidate"
        emptyMessage="No chats yet. Open a candidate application and start a conversation from Message."
      />
    </>
  );
}
