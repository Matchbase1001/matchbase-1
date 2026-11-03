import type { ChatMessage, Conversation } from "@/lib/domain/types";
import type { TeamConversation } from "@/lib/domain/workforce";

export type HiringConversationMeta = Pick<
  Conversation,
  | "id"
  | "candidateStarred"
  | "employerStarred"
  | "candidateLastReadAt"
  | "employerLastReadAt"
  | "updatedAt"
>;

export type AppendMessageResult = {
  /** False when an existing row matched the durable clientId (idempotent retry). */
  created: boolean;
  message: ChatMessage;
  conversation: Conversation | TeamConversation;
};

/**
 * Hiring + workplace messaging persistence.
 * Demo and Supabase adapters implement the same shapes; never fall back across modes.
 */
export interface MessagingRepo {
  listHiringConversations(opts?: { orgId?: string; candidateId?: string }): Promise<Conversation[]>;
  getHiringConversation(id: string): Promise<Conversation | null>;
  ensureHiringConversation(orgId: string, candidateId: string): Promise<Conversation>;
  updateHiringConversationMeta(meta: HiringConversationMeta): Promise<Conversation>;
  /** Exactly-once append when message.clientId is set for the same sender. */
  appendHiringMessage(conversationId: string, message: ChatMessage): Promise<AppendMessageResult>;
  updateHiringMessage(conversationId: string, message: ChatMessage): Promise<ChatMessage>;

  listTeamConversations(opts?: { orgId?: string }): Promise<TeamConversation[]>;
  getTeamConversation(id: string): Promise<TeamConversation | null>;
  /**
   * Insert or replace room metadata. Messages are not replaced from `c.messages`
   * on update — use append/updateTeamMessage. When creating, seed messages from c.
   */
  upsertTeamConversation(c: TeamConversation, opts?: { expectedRevision?: number }): Promise<TeamConversation>;
  appendTeamMessage(conversationId: string, message: ChatMessage): Promise<AppendMessageResult>;
  updateTeamMessage(conversationId: string, message: ChatMessage): Promise<ChatMessage>;
  /** Update lastReadBy / memberUserIds / title / updatedAt with optional revision check. */
  updateTeamConversationMeta(
    conversationId: string,
    patch: {
      memberUserIds?: string[];
      lastReadBy?: Record<string, string>;
      title?: string;
      updatedAt: string;
    },
    opts?: { expectedRevision?: number },
  ): Promise<TeamConversation>;
}
