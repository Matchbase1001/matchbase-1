import "server-only";
import type { ChatAttachment } from "@/lib/chat/message";
import { canSeeJob, getEmployerContext } from "@/server/auth/session";
import { db } from "@/server/demo/store";
import { canAccessRoom, teamConversations } from "@/server/services/team-chat";
import { listConversations } from "@/server/services/chat";
import { wf } from "@/server/services/workforce";

/** An attachment the signed-in person is allowed to open, or null. */
export async function findChatAttachment(
  user: { id: string; candidateId?: string },
  conversationId: string,
  messageId: string,
  attachmentId: string,
): Promise<ChatAttachment | null> {
  const state = db();
  const hiring = listConversations().find((c) => c.id === conversationId);
  if (hiring) {
    const message = hiring.messages.find((m) => m.id === messageId);
    const attachment = message?.unsentAt ? undefined : message?.attachments?.find((a) => a.id === attachmentId);
    if (!attachment) return null;
    if (user.candidateId && user.candidateId === hiring.candidateId) return attachment;
    const employer = await getEmployerContext();
    if (!employer || employer.user.id !== user.id || employer.org.id !== hiring.orgId || !employer.can("applications:view")) return null;
    const app = state.applications
      .filter((a) => a.orgId === hiring.orgId && a.candidateId === hiring.candidateId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
    if (!app || !canSeeJob(employer, state.jobs.find((j) => j.id === app.jobId))) return null;
    return attachment;
  }

  const team = teamConversations(wf(state)).find((c) => c.id === conversationId);
  if (!team || !canAccessRoom(state, team, user.id)) return null;
  const message = team.messages.find((m) => m.id === messageId);
  if (!message || message.unsentAt) return null;
  return message.attachments?.find((a) => a.id === attachmentId) ?? null;
}
