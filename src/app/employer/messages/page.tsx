import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Briefcase } from "lucide-react";
import { MessagesInbox, type InboxChat } from "@/components/candidate/messages-inbox";
import { PageHeader } from "@/components/ui/misc";
import { Button } from "@/components/ui/button";
import { SidebarHero, SurfaceSection } from "@/components/shell/app-page";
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

  const unreadCount = inbox.filter((c) => c.unread).length;

  return (
    <>
      <PageHeader
        eyebrow="Hiring"
        title="Candidate conversations"
        description="Unread, starred, and read hiring chats — one thread per application. Team chat lives under Workplace → Messages."
      />

      <SidebarHero>
        <div className="flex flex-col gap-4 p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Briefcase className="size-5 text-sidebar-muted" aria-hidden />
              <span className="text-sm font-medium text-sidebar-muted">Hiring inbox</span>
            </div>
            <p className="mt-2 text-3xl font-semibold tracking-tight tabular-nums sm:text-4xl">
              {unreadCount} unread
            </p>
            <p className="mt-1 max-w-xl text-sm text-sidebar-muted">
              {inbox.length
                ? `${inbox.length} candidate chat${inbox.length === 1 ? "" : "s"} · need the floor? Team messages are next door.`
                : "No candidate chats yet — open an application and hit Message."}
            </p>
          </div>
          <Button asChild className="bg-white text-[#14213d] hover:bg-white/90">
            <Link href="/employer/messages/team">
              Team messages
              <ArrowRight />
            </Link>
          </Button>
        </div>
      </SidebarHero>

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
