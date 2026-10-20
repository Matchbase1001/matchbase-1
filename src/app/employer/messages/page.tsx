import type { Metadata } from "next";
import { MessagesInbox, type InboxChat } from "@/components/candidate/messages-inbox";
import { PageHeader } from "@/components/ui/misc";
import { isConversationUnreadForEmployer } from "@/lib/chat/inbox";
import { relativeTime } from "@/lib/utils";
import { requireEmployer, canSeeJob } from "@/server/auth/session";
import { db } from "@/server/demo/store";
import { listConversations } from "@/server/services/chat";
import { candidateName, userName } from "@/server/queries/employer";
import { TeamSection } from "@/components/workforce/team-section";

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
    const unread = isConversationUnreadForEmployer(c, orgMemberIds);
    const lastFromCandidate = last && !orgMemberIds.has(last.senderUserId);
    return {
      id: c.id,
      title: name,
      subtitle: jobTitle,
      href: `/employer/candidates/${app.id}/chat`,
      preview: last ? last.body : "No messages yet",
      updatedLabel: relativeTime(c.updatedAt),
      unread,
      starred: !!c.employerStarred,
      hasMessages: c.messages.length > 0,
      lastSenderName: lastFromCandidate ? name : last ? userName(last.senderUserId) : undefined,
    };
  });

  return (
    <>
      <PageHeader title="Messages" description="Team chats with your workplace, plus hiring chats with candidates — unread, starred, and read. Coworker direct messages are private to their members." />
      <section className="mb-6 space-y-3" aria-labelledby="team-h">
        <h2 id="team-h" className="text-base font-semibold">Team</h2>
        <TeamSection userId={ctx.user.id} />
      </section>
      <h2 className="mb-3 text-base font-semibold">Hiring</h2>
      <MessagesInbox
        chats={inbox}
        heading="Chats by candidate"
        emptyMessage="No chats yet. Open a candidate application and start a conversation from Message."
      />
    </>
  );
}
