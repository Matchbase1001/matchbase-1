import type { Conversation } from "@/lib/domain/types";

/** True when the latest message is from the employer side and the candidate hasn't opened it. */
export function isConversationUnreadForCandidate(
  conv: Pick<Conversation, "messages" | "candidateLastReadAt">,
  candidateUserId: string,
): boolean {
  const last = conv.messages[conv.messages.length - 1];
  if (!last) return false;
  if (last.senderUserId === candidateUserId) return false;
  if (!conv.candidateLastReadAt) return true;
  return last.at > conv.candidateLastReadAt;
}

/** @deprecated Prefer isConversationUnreadForCandidate */
export const isConversationUnread = isConversationUnreadForCandidate;

/** True when the latest message is from outside the employer team and they haven't opened it. */
export function isConversationUnreadForEmployer(
  conv: Pick<Conversation, "messages" | "employerLastReadAt">,
  orgMemberUserIds: Iterable<string>,
): boolean {
  const last = conv.messages[conv.messages.length - 1];
  if (!last) return false;
  const members = orgMemberUserIds instanceof Set ? orgMemberUserIds : new Set(orgMemberUserIds);
  if (members.has(last.senderUserId)) return false;
  if (!conv.employerLastReadAt) return true;
  return last.at > conv.employerLastReadAt;
}

/** Demo / applicant-only replies that aren't tied to a real user account. */
export function shadowCandidateSenderId(candidateId: string): string {
  return `shadow:${candidateId}`;
}

export type InboxFilter = "all" | "unread" | "starred" | "read";

export function matchesInboxFilter(
  conv: Pick<Conversation, "messages" | "candidateLastReadAt" | "candidateStarred">,
  viewerUserId: string,
  filter: InboxFilter,
): boolean {
  const unread = isConversationUnreadForCandidate(conv, viewerUserId);
  switch (filter) {
    case "unread":
      return unread;
    case "starred":
      return !!conv.candidateStarred;
    case "read":
      return !unread && conv.messages.length > 0;
    default:
      return true;
  }
}
