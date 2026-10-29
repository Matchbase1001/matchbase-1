import "server-only";
import { buildThreadMessage, everyoneElseReadAt, messagePreview } from "@/lib/chat/message";
import type { DockConversation } from "@/lib/chat/messaging-dock";
import { isConversationUnreadForEmployer } from "@/lib/chat/inbox";
import { canSeeJob, type EmployerContext } from "@/server/auth/session";
import { db } from "@/server/demo/store";
import { listConversations } from "@/server/services/chat";
import { unreadTeamCount, visibleTeamConversations } from "@/server/services/team-chat";
import { candidateName, userName } from "@/server/queries/employer";

export type { DockConversation, DockSide } from "@/lib/chat/messaging-dock";

/** Conversations for the floating messaging dock on the employer shell. */
export function messagingDockFor(ctx: EmployerContext): {
  selfName: string;
  hiring: DockConversation[];
  workplace: DockConversation[];
} {
  const state = db();
  const selfName = ctx.user.name;
  const hiring: DockConversation[] = [];
  const workplace: DockConversation[] = [];

  if (ctx.can("applications:view")) {
    const orgMemberIds = new Set(state.members.filter((m) => m.orgId === ctx.org.id).map((m) => m.userId));
    for (const c of listConversations().filter((x) => x.orgId === ctx.org.id)) {
      const app = state.applications
        .filter((a) => a.orgId === c.orgId && a.candidateId === c.candidateId)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
      if (!app || !canSeeJob(ctx, state.jobs.find((j) => j.id === app.jobId))) continue;
      const cand = state.candidates.find((x) => x.id === c.candidateId);
      const name = candidateName(c.candidateId);
      const jobTitle = state.jobs.find((j) => j.id === app.jobId)?.title ?? "Application";
      const avatarUrl = cand?.photo ? `/employer/candidates/${app.id}/photo?v=${encodeURIComponent(cand.photo.uploadedAt)}` : undefined;
      const last = c.messages[c.messages.length - 1];
      hiring.push({
        id: c.id,
        side: "hiring",
        title: name,
        subtitle: jobTitle,
        avatarUrl,
        unread: isConversationUnreadForEmployer(c, orgMemberIds),
        starred: !!c.employerStarred,
        href: `/employer/candidates/${app.id}/chat`,
        preview: messagePreview(last),
        updatedAt: c.updatedAt,
        messages: c.messages.slice(-40).map((m) => {
          const fromOrg = orgMemberIds.has(m.senderUserId);
          const nameOf = (id: string) => (orgMemberIds.has(id) ? (id === ctx.user.id ? selfName : userName(id)) : name);
          return buildThreadMessage({
            message: m,
            all: c.messages,
            viewerId: ctx.user.id,
            side: fromOrg ? "right" : "left",
            senderName: nameOf(m.senderUserId),
            nameOf,
            avatarUrl: fromOrg ? undefined : avatarUrl,
            badge: fromOrg ? "HIRE" : undefined,
            conversationId: c.id,
            peerReadAt: c.candidateLastReadAt,
          });
        }),
      });
    }
    hiring.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  for (const c of visibleTeamConversations(state, ctx.user.id).filter((x) => x.orgId === ctx.org.id)) {
    const nameOf = (id: string) =>
      state.users.find((u) => u.id === id)?.name ?? (state.employees ?? []).find((e) => e.userId === id)?.fullName ?? "Teammate";
    const title =
      c.kind === "workplace" ? (c.title ?? "Workplace") : nameOf(c.memberUserIds.find((m) => m !== ctx.user.id) ?? ctx.user.id);
    const last = c.messages[c.messages.length - 1];
    workplace.push({
      id: c.id,
      side: "workplace",
      title,
      subtitle: c.kind === "workplace" ? "Team room" : "Direct message",
      unread: unreadTeamCount(c, ctx.user.id) > 0,
      starred: false,
      href: "/employer/messages/team",
      preview: messagePreview(last),
      updatedAt: c.updatedAt,
      messages: c.messages.slice(-40).map((m) =>
        buildThreadMessage({
          message: m,
          all: c.messages,
          viewerId: ctx.user.id,
          side: m.senderUserId === ctx.user.id ? "right" : "left",
          senderName: m.senderUserId === ctx.user.id ? selfName : nameOf(m.senderUserId),
          nameOf,
          conversationId: c.id,
          peerReadAt: everyoneElseReadAt(c.memberUserIds, c.lastReadBy, ctx.user.id),
        }),
      ),
    });
  }
  workplace.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  return { selfName, hiring, workplace };
}
