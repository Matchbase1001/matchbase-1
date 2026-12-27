import "server-only";
import type { ChatAttachment } from "@/lib/chat/message";
import { canSeeJob, getEmployerContext } from "@/server/auth/session";
import { getMessagingRepo, getTeamMessagingRepo } from "@/server/db";
import { canAccessRoomOnSnapshot } from "@/server/services/team-chat";
import { loadHiringChatContext, loadTeamAuthSnapshot } from "@/server/queries/messaging-auth";

/** An attachment the signed-in person is allowed to open, or null. */
export async function findChatAttachment(
  user: { id: string; candidateId?: string },
  conversationId: string,
  messageId: string,
  attachmentId: string,
): Promise<ChatAttachment | null> {
  const repo = getMessagingRepo();
  const hiring = await repo.getHiringConversation(conversationId);
  if (hiring) {
    const message = hiring.messages.find((m) => m.id === messageId);
    const attachment = message?.unsentAt ? undefined : message?.attachments?.find((a) => a.id === attachmentId);
    if (!attachment) return null;
    if (user.candidateId && user.candidateId === hiring.candidateId) return attachment;
    const employer = await getEmployerContext();
    if (!employer || employer.user.id !== user.id || employer.org.id !== hiring.orgId || !employer.can("applications:view")) {
      return null;
    }
    const ctx = await loadHiringChatContext(hiring.orgId, hiring.candidateId);
    if (!ctx || !canSeeJob(employer, ctx.job ?? undefined)) return null;
    return attachment;
  }

  const team = await getTeamMessagingRepo().getTeamConversation(conversationId);
  if (!team) return null;
  const snap = await loadTeamAuthSnapshot(team.orgId);
  if (!canAccessRoomOnSnapshot(snap, team, user.id)) return null;
  const message = team.messages.find((m) => m.id === messageId);
  if (!message || message.unsentAt) return null;
  return message.attachments?.find((a) => a.id === attachmentId) ?? null;
}
