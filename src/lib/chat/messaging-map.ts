import type { ChatMessage, Conversation } from "@/lib/domain/types";
import type { TeamConversation } from "@/lib/domain/workforce";
import type { ChatAttachment, ChatReaction } from "@/lib/chat/message";
import { isReactionEmoji } from "@/lib/chat/message";

type Json = Record<string, unknown>;

function asString(v: unknown, fallback = ""): string {
  return typeof v === "string" ? v : fallback;
}

function asOptionalString(v: unknown): string | undefined {
  return typeof v === "string" && v.length > 0 ? v : undefined;
}

function asBool(v: unknown): boolean | undefined {
  return typeof v === "boolean" ? v : undefined;
}

function mapReactions(raw: unknown): ChatReaction[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: ChatReaction[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const row = item as Json;
    const userId = asString(row.userId ?? row.user_id);
    const emoji = asString(row.emoji);
    if (!userId || !isReactionEmoji(emoji)) continue;
    out.push({ userId, emoji });
  }
  return out.length ? out : undefined;
}

function mapAttachments(raw: unknown): ChatAttachment[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: ChatAttachment[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const row = item as Json;
    const id = asString(row.id);
    const fileName = asString(row.fileName ?? row.file_name);
    const mimeType = asString(row.mimeType ?? row.mime_type);
    const storageKey = asString(row.storageKey ?? row.storage_key);
    const kind = asString(row.kind) === "image" ? "image" : "file";
    const sizeBytes = typeof row.sizeBytes === "number" ? row.sizeBytes : typeof row.size_bytes === "number" ? row.size_bytes : 0;
    if (!id || !fileName || !storageKey) continue;
    out.push({ id, fileName, mimeType, sizeBytes, storageKey, kind });
  }
  return out.length ? out : undefined;
}

/** Map a hiring / team message row (snake or camel) to ChatMessage. */
export function mapChatMessageRow(row: Json): ChatMessage {
  const at = asString(row.at ?? row.created_at ?? row.createdAt);
  const message: ChatMessage = {
    id: asString(row.id),
    senderUserId: asString(row.sender_user_id ?? row.senderUserId),
    body: asString(row.body),
    at,
  };
  const clientId = asOptionalString(row.client_id ?? row.clientId);
  const editedAt = asOptionalString(row.edited_at ?? row.editedAt);
  const unsentAt = asOptionalString(row.unsent_at ?? row.unsentAt);
  const replyToId = asOptionalString(row.reply_to_id ?? row.replyToId);
  const pinned = asBool(row.pinned);
  const forwarded = asBool(row.forwarded);
  const reactions = mapReactions(row.reactions);
  const attachments = mapAttachments(row.attachments);
  if (clientId) message.clientId = clientId;
  if (editedAt) message.editedAt = editedAt;
  if (unsentAt) message.unsentAt = unsentAt;
  if (replyToId) message.replyToId = replyToId;
  if (pinned) message.pinned = true;
  if (forwarded) message.forwarded = true;
  if (reactions) message.reactions = reactions;
  if (attachments) message.attachments = attachments;
  return message;
}

export function chatMessageToSnake(message: ChatMessage): Json {
  return {
    id: message.id,
    sender_user_id: message.senderUserId,
    body: message.body,
    created_at: message.at,
    client_id: message.clientId ?? null,
    edited_at: message.editedAt ?? null,
    unsent_at: message.unsentAt ?? null,
    pinned: !!message.pinned,
    forwarded: !!message.forwarded,
    reply_to_id: message.replyToId ?? null,
    reactions: message.reactions ?? [],
    attachments: message.attachments ?? [],
  };
}

export function mapHiringConversationRow(row: Json, messages: ChatMessage[] = []): Conversation {
  const conv: Conversation = {
    id: asString(row.id),
    orgId: asString(row.org_id ?? row.orgId),
    candidateId: asString(row.candidate_id ?? row.candidateId),
    messages,
    createdAt: asString(row.created_at ?? row.createdAt),
    updatedAt: asString(row.updated_at ?? row.updatedAt),
  };
  if (asBool(row.candidate_starred ?? row.candidateStarred)) conv.candidateStarred = true;
  if (asBool(row.employer_starred ?? row.employerStarred)) conv.employerStarred = true;
  const candidateLastReadAt = asOptionalString(row.candidate_last_read_at ?? row.candidateLastReadAt);
  const employerLastReadAt = asOptionalString(row.employer_last_read_at ?? row.employerLastReadAt);
  if (candidateLastReadAt) conv.candidateLastReadAt = candidateLastReadAt;
  if (employerLastReadAt) conv.employerLastReadAt = employerLastReadAt;
  return conv;
}

export function mapTeamConversationRow(row: Json, messages: ChatMessage[] = []): TeamConversation {
  const memberRaw = row.member_user_ids ?? row.memberUserIds ?? [];
  const memberUserIds = Array.isArray(memberRaw) ? memberRaw.map((id) => String(id)) : [];
  const lastReadRaw = (row.last_read_by ?? row.lastReadBy ?? {}) as Record<string, unknown>;
  const lastReadBy: Record<string, string> = {};
  for (const [k, v] of Object.entries(lastReadRaw)) {
    if (typeof v === "string") lastReadBy[k] = v;
  }
  const rawKind = asString(row.kind);
  const kind = rawKind === "workplace" || rawKind === "group" ? rawKind : "direct";
  const c: TeamConversation = {
    id: asString(row.id),
    orgId: asString(row.org_id ?? row.orgId),
    kind,
    memberUserIds,
    messages,
    lastReadBy,
    createdAt: asString(row.created_at ?? row.createdAt),
    updatedAt: asString(row.updated_at ?? row.updatedAt),
  };
  const workplaceId = asOptionalString(row.workplace_id ?? row.workplaceId);
  const title = asOptionalString(row.title);
  if (workplaceId) c.workplaceId = workplaceId;
  if (title) c.title = title;
  return c;
}

/** Find an existing message by durable client op id for the same sender. */
export function findIdempotentMessage<T extends { clientId?: string; senderUserId: string }>(
  messages: T[],
  senderUserId: string,
  clientId: string | undefined,
): T | undefined {
  if (!clientId) return undefined;
  return messages.find((m) => m.clientId === clientId && m.senderUserId === senderUserId);
}
