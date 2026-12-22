/** Shared chat message shape for hiring rooms and workplace team rooms. */

export const REACTION_EMOJIS = ["👍", "❤️"] as const;
export type ReactionEmoji = (typeof REACTION_EMOJIS)[number];

/** Composer inserts. Reactions stay limited to thumbs up and heart. */
export const COMPOSER_EMOJIS = [
  { emoji: "❤️", label: "Heart" },
  { emoji: "👍", label: "Thumbs up" },
  { emoji: "😊", label: "Happy face" },
  { emoji: "😢", label: "Sad face" },
] as const;

export const MAX_MESSAGE_CHARS = 2000;
export const MAX_CHAT_FILES = 4;
export const MAX_CHAT_FILE_BYTES = 4 * 1024 * 1024; // under the host's 4.5 MB request limit
export const MAX_CHAT_PHOTO_BYTES = 8 * 1024 * 1024;
/** All attachments in one message together: one request, under the host's 4.5 MB limit. */
export const MAX_CHAT_MESSAGE_BYTES = 4 * 1024 * 1024;

export interface ChatReaction {
  userId: string;
  emoji: ReactionEmoji;
}

export interface ChatAttachment {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  storageKey: string;
  kind: "image" | "file";
}

export interface MutableMessage {
  id: string;
  senderUserId: string;
  body: string;
  at: string;
  editedAt?: string;
  unsentAt?: string;
  pinned?: boolean;
  forwarded?: boolean;
  replyToId?: string;
  reactions?: ChatReaction[];
  attachments?: ChatAttachment[];
}

export interface ThreadAttachment {
  id: string;
  fileName: string;
  kind: "image" | "file";
  href: string;
}

export interface ThreadMessage {
  id: string;
  body: string;
  at: string;
  side: "left" | "right";
  own: boolean;
  senderName: string;
  avatarUrl?: string;
  /** Small label on the avatar, such as the hiring-chat mark. */
  badge?: string;
  editedAt?: string;
  unsent?: boolean;
  pinned?: boolean;
  forwarded?: boolean;
  replyTo?: { senderName: string; body: string };
  reactions: { emoji: ReactionEmoji; count: number; mine: boolean }[];
  attachments: ThreadAttachment[];
  delivery?: "sending" | "sent" | "read" | "failed";
  /** People in the room, other than the sender, who have not opened the chat since this message. */
  unreadBy?: number;
}

export function isReactionEmoji(value: string): value is ReactionEmoji {
  return (REACTION_EMOJIS as readonly string[]).includes(value);
}

export function messagePreview(message: Pick<MutableMessage, "body" | "unsentAt" | "attachments"> | undefined): string {
  if (!message) return "No messages yet";
  if (message.unsentAt) return "Message unsent";
  const text = message.body.trim();
  if (text) return text;
  const file = message.attachments?.[0];
  if (!file) return "Message";
  return file.kind === "image" ? "Photo" : file.fileName;
}

export function deliveryPhrase(status: "sending" | "sent" | "read" | "failed", iso: string, now = Date.now()): string {
  if (status === "sending") return "Sending…";
  if (status === "failed") return "Not sent";
  const prefix = status === "read" ? "Read" : "Sent";
  const diff = Math.max(0, now - new Date(iso).getTime());
  const minutes = Math.round(diff / 60000);
  if (minutes < 1) return `${prefix} just now`;
  if (minutes < 60) return `${prefix} ${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${prefix} ${hours}h ago`;
  const days = Math.round(hours / 24);
  return `${prefix} ${days}d ago`;
}

export function deliveryStatus(at: string, peerReadAt: string | undefined): "sent" | "read" {
  return peerReadAt && peerReadAt >= at ? "read" : "sent";
}

/**
 * How many room members still have not read this message.
 * The sender is left out: they see it as soon as they send it.
 * A read time equal to the message time counts as read.
 */
export function unreadByCount(
  memberIds: string[],
  lastReadBy: Record<string, string | undefined>,
  senderId: string,
  messageAt: string,
): number {
  const seen = new Set<string>();
  let unread = 0;
  for (const id of memberIds) {
    if (!id || id === senderId || seen.has(id)) continue;
    seen.add(id);
    const readAt = lastReadBy[id];
    if (!readAt || readAt < messageAt) unread += 1;
  }
  return unread;
}

/** Earliest moment every other participant had opened the room, or undefined when someone still hasn't. */
export function everyoneElseReadAt(memberIds: string[], lastReadBy: Record<string, string | undefined>, senderId: string): string | undefined {
  const others = memberIds.filter((id) => id !== senderId);
  if (!others.length) return undefined;
  let earliest: string | undefined;
  for (const id of others) {
    const at = lastReadBy[id];
    if (!at) return undefined;
    if (!earliest || at < earliest) earliest = at;
  }
  return earliest;
}

export function chatFileSelectionError(file: File, kind: "image" | "file"): string | null {
  if (file.size <= 0) return kind === "image" ? "Choose a photo to upload." : "Choose a file to upload.";
  const max = kind === "image" ? MAX_CHAT_PHOTO_BYTES : MAX_CHAT_FILE_BYTES;
  if (file.size > max) return kind === "image" ? "Photos must be 8 MB or smaller." : "Files must be 4 MB or smaller.";
  return null;
}

export function attachmentHref(conversationId: string, messageId: string, attachmentId: string): string {
  return `/chat/files/${encodeURIComponent(conversationId)}/${encodeURIComponent(messageId)}/${encodeURIComponent(attachmentId)}`;
}

export function applyEdit(message: MutableMessage, userId: string, body: string, now: string): void {
  if (message.senderUserId !== userId) throw new Error("You can only edit your own messages.");
  if (message.unsentAt) throw new Error("This message was unsent.");
  const text = body.trim();
  if (!text) throw new Error("Write a message first.");
  if (text.length > MAX_MESSAGE_CHARS) throw new Error("Messages can be up to 2,000 characters.");
  message.body = text;
  message.editedAt = now;
}

/** Clears the message for everyone and returns attachments that should be deleted from storage. */
export function applyUnsend(message: MutableMessage, userId: string, now: string): ChatAttachment[] {
  if (message.senderUserId !== userId) throw new Error("You can only unsend your own messages.");
  if (message.unsentAt) return [];
  const removed = message.attachments ?? [];
  message.body = "";
  message.attachments = undefined;
  message.reactions = undefined;
  message.replyToId = undefined;
  message.pinned = false;
  message.unsentAt = now;
  return removed;
}

export function applyPin(message: MutableMessage): boolean {
  if (message.unsentAt) throw new Error("Unsent messages can't be pinned.");
  message.pinned = !message.pinned;
  return message.pinned;
}

export function applyReaction(message: MutableMessage, userId: string, emoji: string): void {
  if (message.unsentAt) throw new Error("You can't react to an unsent message.");
  if (!isReactionEmoji(emoji)) throw new Error("That reaction isn't available.");
  const list = message.reactions ?? [];
  const existing = list.find((r) => r.userId === userId && r.emoji === emoji);
  message.reactions = existing ? list.filter((r) => r !== existing) : [...list, { userId, emoji }];
}

export function buildThreadMessage(opts: {
  message: MutableMessage;
  all: MutableMessage[];
  viewerId: string;
  side: "left" | "right";
  senderName: string;
  nameOf: (userId: string) => string;
  avatarUrl?: string;
  badge?: string;
  conversationId: string;
  peerReadAt?: string;
  memberIds?: string[];
  lastReadBy?: Record<string, string | undefined>;
}): ThreadMessage {
  const { message, all, viewerId, conversationId } = opts;
  const own = message.senderUserId === viewerId;
  const unreadBy = message.unsentAt
    ? undefined
    : opts.memberIds
      ? unreadByCount(opts.memberIds, opts.lastReadBy ?? {}, message.senderUserId, message.at)
      : own
        ? opts.peerReadAt && opts.peerReadAt >= message.at
          ? 0
          : 1
        : undefined;
  const replySource = message.replyToId ? all.find((m) => m.id === message.replyToId) : undefined;
  return {
    id: message.id,
    body: message.unsentAt ? "" : message.body,
    at: message.at,
    side: opts.side,
    own,
    senderName: opts.senderName,
    avatarUrl: opts.avatarUrl,
    badge: opts.badge,
    editedAt: message.unsentAt ? undefined : message.editedAt,
    unsent: !!message.unsentAt,
    pinned: !!message.pinned && !message.unsentAt,
    forwarded: !!message.forwarded && !message.unsentAt,
    replyTo: replySource
      ? { senderName: opts.nameOf(replySource.senderUserId), body: messagePreview(replySource) }
      : undefined,
    reactions: presentReactions(message.unsentAt ? undefined : message.reactions, viewerId),
    attachments: message.unsentAt
      ? []
      : (message.attachments ?? []).map((a) => ({
          id: a.id,
          fileName: a.fileName,
          kind: a.kind,
          href: attachmentHref(conversationId, message.id, a.id),
        })),
    delivery: own && !message.unsentAt ? deliveryStatus(message.at, opts.peerReadAt) : undefined,
    unreadBy,
  };
}

function presentReactions(reactions: ChatReaction[] | undefined, viewerId: string): ThreadMessage["reactions"] {
  return REACTION_EMOJIS.flatMap((emoji) => {
    const people = (reactions ?? []).filter((r) => r.emoji === emoji);
    if (!people.length) return [];
    return [{ emoji, count: people.length, mine: people.some((r) => r.userId === viewerId) }];
  });
}
