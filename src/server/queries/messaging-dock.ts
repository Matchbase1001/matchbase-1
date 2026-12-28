import "server-only";
import { buildThreadMessage, messagePreview } from "@/lib/chat/message";
import type { DockConversation } from "@/lib/chat/messaging-dock";
import { isConversationUnreadForEmployer } from "@/lib/chat/inbox";
import { canSeeJob, type EmployerContext } from "@/server/auth/session";
import { unreadTeamCount, canAccessRoomOnSnapshot } from "@/server/services/team-chat";
import { loadHiringChatContext, loadProfileNames, loadTeamAuthSnapshot } from "@/server/queries/messaging-auth";
import { teamPhotoSrcByPerson } from "@/server/queries/team-avatar";
import { listConversations, listTeamConversationsForOrg } from "@/server/services/chat";

export type { DockConversation, DockSide } from "@/lib/chat/messaging-dock";

/** Conversations for the floating messaging dock on the employer shell. */
export async function messagingDockFor(ctx: EmployerContext): Promise<{
  selfName: string;
  hiring: DockConversation[];
  workplace: DockConversation[];
}> {
  const selfName = ctx.user.name;
  const hiring: DockConversation[] = [];
  const workplace: DockConversation[] = [];
  const canViewApplications = ctx.can("applications:view");

  const [conversations, snap, teamRoomsAll] = await Promise.all([
    canViewApplications ? listConversations({ orgId: ctx.org.id }) : Promise.resolve([]),
    loadTeamAuthSnapshot(ctx.org.id),
    listTeamConversationsForOrg(ctx.org.id),
  ]);

  if (canViewApplications) {
    const chatContexts = await Promise.all(conversations.map((c) => loadHiringChatContext(c.orgId, c.candidateId)));
    const memberNames = await loadProfileNames(chatContexts.flatMap((chatCtx) => chatCtx?.orgMemberUserIds ?? []));
    conversations.forEach((c, i) => {
      const chatCtx = chatContexts[i];
      if (!chatCtx || !canSeeJob(ctx, chatCtx.job ?? undefined)) return;
      const name = chatCtx.candidate.preferredName || chatCtx.candidate.fullName;
      const jobTitle = chatCtx.job?.title ?? "Application";
      const avatarUrl = chatCtx.candidate.photo
        ? `/employer/candidates/${chatCtx.application.id}/photo?v=${encodeURIComponent(chatCtx.candidate.photo.uploadedAt)}`
        : undefined;
      const last = c.messages[c.messages.length - 1];
      const orgMemberIds = new Set(chatCtx.orgMemberUserIds);
      hiring.push({
        id: c.id,
        side: "hiring",
        title: name,
        subtitle: jobTitle,
        avatarUrl,
        unread: isConversationUnreadForEmployer(c, orgMemberIds),
        starred: !!c.employerStarred,
        href: `/employer/candidates/${chatCtx.application.id}/chat`,
        preview: messagePreview(last),
        updatedAt: c.updatedAt,
        messages: c.messages.slice(-40).map((m) => {
          const fromOrg = orgMemberIds.has(m.senderUserId);
          const nameOf = (id: string) => (orgMemberIds.has(id) ? (memberNames.get(id) ?? (id === ctx.user.id ? selfName : "Teammate")) : name);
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
    });
    hiring.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  const teamRooms = teamRoomsAll.filter((c) => canAccessRoomOnSnapshot(snap, c, ctx.user.id));
  const teamPhotos = await teamPhotoSrcByPerson(snap.employees);
  for (const c of teamRooms) {
    const nameOf = (id: string) =>
      snap.users.find((u) => u.id === id)?.name ??
      snap.employees.find((e) => e.userId === id || e.id === id)?.fullName ??
      "Teammate";
    const peerId = c.memberUserIds.find((m) => m !== ctx.user.id);
    const title =
      c.kind === "workplace"
        ? (c.title ?? "Workplace")
        : c.kind === "group"
          ? (c.title ?? "Group")
          : nameOf(peerId ?? ctx.user.id);
    const last = c.messages[c.messages.length - 1];
    workplace.push({
      id: c.id,
      side: "workplace",
      title,
      avatarUrl: c.kind === "direct" && peerId ? teamPhotos[peerId] : undefined,
      subtitle: c.kind === "workplace" ? "Team room" : c.kind === "group" ? "Group" : "Direct message",
      unread: unreadTeamCount(c, ctx.user.id) > 0,
      starred: false,
      href: `/employer/messages/team?conversationId=${encodeURIComponent(c.id)}`,
      preview: messagePreview(last),
      updatedAt: c.updatedAt,
      messages: [],
    });
  }
  workplace.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  return { selfName, hiring, workplace };
}
