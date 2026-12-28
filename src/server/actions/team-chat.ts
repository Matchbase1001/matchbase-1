"use server";

import { blockedBy } from "@/server/chat-safety";
import { revalidatePath } from "next/cache";
import {
  applyEdit,
  applyPin,
  applyReaction,
  applyUnsend,
  MAX_CHAT_FILES,
  MAX_MESSAGE_CHARS,
  messagePreview,
  type ChatAttachment,
  type MutableMessage,
} from "@/lib/chat/message";
import { employeeTeamHref, employerTeamMessagesHref } from "@/lib/workforce/workplace-hrefs";
import {
  canAccessRoomOnSnapshot,
  canUseTeamChatOnSnapshot,
  directRoomKey,
  groupRoster,
  messageableTeamOnSnapshot,
  sliceTeamMessages,
} from "@/server/services/team-chat";
import { MESSAGING_DENIAL } from "@/lib/chat/messaging-denial";
import { getSessionUser } from "@/server/auth/session";
import { getTeamMessagingRepo } from "@/server/db";
import { joinWorkplaceRoomIfEligible } from "@/server/services/team-chat-join";
import {
  chatAttachmentFolderId,
  copyAuthorizedChatFile,
  deleteChatAttachment,
  storeAuthorizedChatUpload,
  UploadError,
} from "@/server/services/chat-attachments";
import { emitNotification, recordAuditEvent } from "@/server/services/notifications";
import { newId } from "@/server/util/ids";
import { run, UserFacingError, type ActionResult } from "./result";
import { buildThreadMessage, everyoneElseReadAt, type ThreadMessage } from "@/lib/chat/message";
import type { ChatMessage } from "@/lib/domain/types";
import type { TeamConversation } from "@/lib/domain/workforce";
import { loadTeamAuthSnapshot } from "@/server/queries/messaging-auth";
import { teamPhotoSrcByPerson } from "@/server/queries/team-avatar";

function teamMessageHref(isManagerSide: boolean, conversationId: string) {
  return isManagerSide ? employerTeamMessagesHref({ conversationId }) : employeeTeamHref({ conversationId });
}

const now = () => new Date().toISOString();

async function me() {
  const session = await getSessionUser();
  if (!session) throw new UserFacingError(MESSAGING_DENIAL.sessionExpired);
  return session.user;
}

async function mine(conversationId: string, userId: string): Promise<{ c: TeamConversation; snap: Awaited<ReturnType<typeof loadTeamAuthSnapshot>> }> {
  const repo = getTeamMessagingRepo();
  let c = await repo.getTeamConversation(conversationId);
  if (!c && (await joinWorkplaceRoomIfEligible(conversationId, userId))) c = await repo.getTeamConversation(conversationId);
  const snap = await loadTeamAuthSnapshot(c?.orgId);
  // Guessed IDs get the same answer as missing ones: no tenant/site leaks.
  // Room access is rechecked against CURRENT assignment/employment, so a
  // transferred or offboarded member loses the room immediately.
  // Same message for missing and revoked: no confirmation that a room id exists.
  if (!c || !canAccessRoomOnSnapshot(snap, c, userId)) throw new UserFacingError(MESSAGING_DENIAL.notFound);
  return { c, snap };
}

/** Start (or reopen) a direct conversation with a coworker/manager in one of MY organisations. Deduplicated. */
export async function openTeamDirect(orgId: string, otherUserId: string): Promise<ActionResult<{ conversationId: string }>> {
  return run(async () => {
    const user = await me();
    const snap = await loadTeamAuthSnapshot(orgId);
    if (!canUseTeamChatOnSnapshot(snap, orgId, user.id)) {
      throw new UserFacingError(MESSAGING_DENIAL.noWorkplaceAccess);
    }
    const people = messageableTeamOnSnapshot(snap, orgId, user.id);
    if (!people.some((p) => p.id === otherUserId)) {
      throw new UserFacingError("That person is not an active coworker or team member here.");
    }
    if ((await blockedBy(user.id)).includes(otherUserId) || (await blockedBy(otherUserId)).includes(user.id)) throw new UserFacingError("You can't message this person.");
    const key = directRoomKey(orgId, user.id, otherUserId);
    const repo = getTeamMessagingRepo();
    const existing = (await repo.listTeamConversations({ orgId })).find(
      (c) => c.kind === "direct" && directRoomKey(c.orgId, c.memberUserIds[0]!, c.memberUserIds[1]!) === key,
    );
    if (existing) return { conversationId: existing.id };
    const at = now();
    const c: TeamConversation = {
      id: newId("tch"),
      orgId,
      kind: "direct",
      memberUserIds: [user.id, otherUserId],
      messages: [],
      lastReadBy: { [user.id]: at },
      createdAt: at,
      updatedAt: at,
    };
    await repo.upsertTeamConversation(c);
    revalidatePath("/candidate/messages");
    revalidatePath("/employer/messages");
    return { conversationId: c.id };
  });
}

/** Open (or join) the workplace group room for a workplace the user is assigned to / manages. */
export async function openTeamWorkplace(orgId: string, workplaceId: string, title: string): Promise<ActionResult<{ conversationId: string }>> {
  return run(async () => {
    const user = await me();
    const snap = await loadTeamAuthSnapshot(orgId);
    if (!canUseTeamChatOnSnapshot(snap, orgId, user.id)) {
      throw new UserFacingError(MESSAGING_DENIAL.noWorkplaceAccess);
    }
    const isManager = snap.members.some((m) => m.orgId === orgId && m.userId === user.id);
    const assigned = snap.employees.some(
      (e) => e.orgId === orgId && e.userId === user.id && e.status === "active" && e.workplaceIds.includes(workplaceId),
    );
    if (!isManager && !assigned) throw new UserFacingError("You are not assigned to this workplace.");

    // Checked above that this person belongs here. A newcomer can't see the room until they're a member,
    // so finding it and adding them is done with server access.
    const repo = getTeamMessagingRepo();
    const existing = (await repo.listTeamConversations({ orgId })).find(
      (c) => c.kind === "workplace" && c.orgId === orgId && c.workplaceId === workplaceId,
    );
    if (existing) {
      if (!existing.memberUserIds.includes(user.id)) {
        await repo.updateTeamConversationMeta(existing.id, {
          memberUserIds: [...existing.memberUserIds, user.id],
          updatedAt: now(),
        });
      }
      return { conversationId: existing.id };
    }

    const members = new Set<string>([user.id]);
    for (const e of snap.employees) {
      if (e.orgId === orgId && e.userId && e.status === "active" && e.workplaceIds.includes(workplaceId)) members.add(e.userId);
    }
    for (const m of snap.members) if (m.orgId === orgId) members.add(m.userId);
    const at = now();
    const c: TeamConversation = {
      id: newId("tch"),
      orgId,
      kind: "workplace",
      workplaceId,
      title: title || "Workplace",
      memberUserIds: [...members],
      messages: [],
      lastReadBy: { [user.id]: at },
      createdAt: at,
      updatedAt: at,
    };
    await repo.upsertTeamConversation(c);
    revalidatePath("/candidate/messages");
    revalidatePath("/employer/messages");
    return { conversationId: c.id };
  });
}

/** Start a group with teammates the actor is allowed to message. Outsiders are rejected. */
export async function openTeamGroup(input: {
  orgId: string;
  memberUserIds: string[];
  title?: string;
}): Promise<ActionResult<{ conversationId: string }>> {
  return run(async () => {
    const user = await me();
    const orgId = input.orgId;
    const snap = await loadTeamAuthSnapshot(orgId);
    if (!canUseTeamChatOnSnapshot(snap, orgId, user.id)) {
      throw new UserFacingError(MESSAGING_DENIAL.noWorkplaceAccess);
    }
    const people = messageableTeamOnSnapshot(snap, orgId, user.id);
    const roster = groupRoster(user.id, people.map((p) => p.id), input.memberUserIds);
    if (!roster.ok) throw new UserFacingError(roster.error);
    const names = roster.memberUserIds.filter((id) => id !== user.id).map((id) => people.find((p) => p.id === id)?.name ?? "Teammate");
    const title = input.title?.trim() || (names.length <= 3 ? names.join(", ") : `${names.slice(0, 2).join(", ")} and ${names.length - 2} others`);
    const at = now();
    const c: TeamConversation = {
      id: newId("tch"),
      orgId,
      kind: "group",
      title: title.slice(0, 80),
      memberUserIds: roster.memberUserIds,
      messages: [],
      lastReadBy: { [user.id]: at },
      createdAt: at,
      updatedAt: at,
    };
    await getTeamMessagingRepo().upsertTeamConversation(c);
    revalidatePath("/candidate/messages");
    revalidatePath("/employer/messages");
    revalidatePath("/employer/messages/team");
    return { conversationId: c.id };
  });
}

/** Add more teammates to a group the actor is already in. */
export async function addTeamGroupMembers(conversationId: string, memberUserIds: string[]): Promise<ActionResult> {
  return run(async () => {
    const user = await me();
    const { c, snap } = await mine(conversationId, user.id);
    if (c.kind !== "group") throw new UserFacingError("People can only be added to a group.");
    const people = messageableTeamOnSnapshot(snap, c.orgId, user.id);
    const allowed = new Set(people.map((p) => p.id));
    const adding: string[] = [];
    for (const id of memberUserIds) {
      if (!id || id === user.id || c.memberUserIds.includes(id) || adding.includes(id)) continue;
      if (!allowed.has(id)) throw new UserFacingError("You can only add people on your team.");
      adding.push(id);
    }
    if (!adding.length) throw new UserFacingError("Choose a teammate who is not already in the group.");
    if (c.memberUserIds.length + adding.length > 50) throw new UserFacingError("A group can include up to 50 people.");
    await getTeamMessagingRepo().updateTeamConversationMeta(c.id, {
      memberUserIds: [...c.memberUserIds, ...adding],
      updatedAt: now(),
    });
    revalidatePath("/candidate/messages");
    revalidatePath("/employer/messages");
    revalidatePath("/employer/messages/team");
    return undefined;
  });
}

/** Send a message. Idempotent per clientId: a retried send never duplicates. In-app only — no SMS/push is claimed. */
export async function sendTeamMessage(conversationId: string, body: string, clientId: string): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const user = await me();
    const { c, snap } = await mine(conversationId, user.id);
    const text = body.trim();
    if (!text) throw new UserFacingError("Write a message first.");
    if (text.length > 4000) throw new UserFacingError("Message is too long.");
    if (c.kind === "direct") {
      const other = c.memberUserIds.find((u) => u !== user.id);
      if (other && ((await blockedBy(user.id)).includes(other) || (await blockedBy(other)).includes(user.id))) throw new UserFacingError("You can't message this person.");
    }

    const at = now();
    const message: ChatMessage = {
      id: newId("msg"),
      senderUserId: user.id,
      body: text,
      at,
      clientId: clientId || undefined,
    };
    const repo = getTeamMessagingRepo();
    const result = await repo.appendTeamMessage(c.id, message);
    if (!result.created) return;

    await repo.updateTeamConversationMeta(c.id, {
      lastReadBy: { ...c.lastReadBy, [user.id]: at },
      updatedAt: at,
    });

    for (const other of c.memberUserIds) {
      if (other === user.id) continue;
      if (!canAccessRoomOnSnapshot(snap, c, other)) continue;
      const isManagerSide = snap.members.some((m) => m.orgId === c.orgId && m.userId === other);
      await emitNotification({
        orgId: c.orgId,
        userId: other,
        kind: "message",
        section: isManagerSide ? undefined : "my_job",
        title: "New team message",
        body: text.slice(0, 120),
        href: teamMessageHref(isManagerSide, c.id),
        idempotencyKey: `team-msg:${message.id}:u:${other}`,
        channels: ["in_app"],
      });
    }
    await recordAuditEvent({
      orgId: c.orgId,
      actorId: user.id,
      action: "team_message.sent",
      targetType: "team_conversation",
      targetId: c.id,
    });
    revalidatePath("/candidate/messages");
    revalidatePath("/employer/messages");
  });
}

export async function markTeamRead(conversationId: string): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const user = await me();
    const { c } = await mine(conversationId, user.id);
    await getTeamMessagingRepo().updateTeamConversationMeta(c.id, {
      lastReadBy: { ...c.lastReadBy, [user.id]: now() },
      updatedAt: c.updatedAt,
    });
  });
}

/** Load an older page of messages for a team conversation (beyond the initial last-50 slice). */
export async function loadEarlierTeamMessages(
  conversationId: string,
  beforeMessageId: string,
): Promise<ActionResult<{ messages: ThreadMessage[]; hasEarlier: boolean }>> {
  return run(async () => {
    const user = await me();
    const { c, snap } = await mine(conversationId, user.id);
    const { page, hasEarlier } = sliceTeamMessages(c.messages, { beforeMessageId });
    const nameOf = (id: string) =>
      snap.users.find((u) => u.id === id)?.name ??
      snap.employees.find((e) => e.userId === id || e.id === id)?.fullName ??
      "Teammate";
    const peerReadAt = everyoneElseReadAt(c.memberUserIds, c.lastReadBy, user.id);
    const photos = await teamPhotoSrcByPerson(snap.employees);
    return {
      messages: page.map((m) =>
        buildThreadMessage({
          message: m,
          all: c.messages,
          viewerId: user.id,
          side: m.senderUserId === user.id ? "right" : "left",
          senderName: nameOf(m.senderUserId),
          nameOf,
          conversationId: c.id,
          peerReadAt,
          memberIds: c.memberUserIds,
          lastReadBy: c.lastReadBy,
          avatarUrl: photos[m.senderUserId],
        }),
      ),
      hasEarlier,
    };
  });
}

function asMutable(message: ChatMessage): MutableMessage {
  return message;
}

async function postTeamMessage(
  conversationId: string,
  body: string,
  clientId: string,
  replyToId: string | undefined,
  files: File[],
): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const user = await me();
    const { c, snap } = await mine(conversationId, user.id);
    const text = body.trim();
    if (!text && files.length === 0) throw new UserFacingError("Write a message first.");
    if (text.length > MAX_MESSAGE_CHARS) throw new UserFacingError("Messages can be up to 2,000 characters.");
    if (files.length > MAX_CHAT_FILES) throw new UserFacingError("You can attach up to 4 files.");
    if (replyToId && !c.messages.some((m) => m.id === replyToId)) {
      throw new UserFacingError("That message is no longer in this chat.");
    }

    const folderId = chatAttachmentFolderId(c.orgId, c.id);
    const stored: ChatAttachment[] = [];
    try {
      for (const file of files) {
        const saved = await storeAuthorizedChatUpload(file, folderId);
        stored.push({ id: newId("att"), ...saved });
      }
    } catch (err) {
      for (const item of stored) await deleteChatAttachment(item.storageKey);
      if (err instanceof UploadError) throw new UserFacingError(err.message);
      throw err;
    }

    const at = now();
    const message: ChatMessage = {
      id: newId("msg"),
      senderUserId: user.id,
      body: text,
      at,
      clientId: clientId || undefined,
      replyToId,
      attachments: stored.length ? stored : undefined,
    };
    const repo = getTeamMessagingRepo();
    const result = await repo.appendTeamMessage(c.id, message);
    if (!result.created) {
      for (const item of stored) await deleteChatAttachment(item.storageKey);
      return;
    }

    await repo.updateTeamConversationMeta(c.id, {
      lastReadBy: { ...c.lastReadBy, [user.id]: at },
      updatedAt: at,
    });

    const previewSource = text || messagePreview({ body: "", attachments: stored });
    for (const other of c.memberUserIds) {
      if (other === user.id) continue;
      if (!canAccessRoomOnSnapshot(snap, c, other)) continue;
      const isManagerSide = snap.members.some((m) => m.orgId === c.orgId && m.userId === other);
      await emitNotification({
        orgId: c.orgId,
        userId: other,
        kind: "message",
        section: isManagerSide ? undefined : "my_job",
        title: "New team message",
        body: previewSource.slice(0, 120),
        href: teamMessageHref(isManagerSide, c.id),
        idempotencyKey: `team-msg:${message.id}:u:${other}`,
        channels: ["in_app"],
      });
    }
    await recordAuditEvent({
      orgId: c.orgId,
      actorId: user.id,
      action: "team_message.sent",
      targetType: "team_conversation",
      targetId: c.id,
      detail: stored.length ? `attachments=${stored.length}` : undefined,
    });
    revalidatePath("/candidate/messages");
    revalidatePath("/employer/messages");
  });
}

/**
 * Comment on (ask about) an announcement. The comment lives in the workplace room as a reply
 * to the announcement, and is shown on the announcement board, not in the main chat. Only the
 * person who announced it and others in that discussion are notified, not the whole team.
 */
export async function commentOnAnnouncement(conversationId: string, announcementId: string, body: string, clientId: string): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const user = await me();
    const { c, snap } = await mine(conversationId, user.id);
    const text = body.trim();
    if (!text) throw new UserFacingError("Write a comment first.");
    if (text.length > MAX_MESSAGE_CHARS) throw new UserFacingError("Comments can be up to 2,000 characters.");
    const ann = c.messages.find((m) => m.id === announcementId && !m.unsentAt);
    if (!ann || !ann.body.startsWith("📣 ")) throw new UserFacingError("That announcement is no longer there.");
    const at = now();
    const message: ChatMessage = { id: newId("msg"), senderUserId: user.id, body: text, at, clientId: clientId || undefined, replyToId: announcementId };
    const repo = getTeamMessagingRepo();
    const result = await repo.appendTeamMessage(c.id, message);
    if (!result.created) return;
    const people = new Set([ann.senderUserId, ...c.messages.filter((m) => m.replyToId === announcementId).map((m) => m.senderUserId)]);
    people.delete(user.id);
    for (const other of people) {
      if (!canAccessRoomOnSnapshot(snap, c, other)) continue;
      const isManagerSide = snap.members.some((m) => m.orgId === c.orgId && m.userId === other);
      await emitNotification({
        orgId: c.orgId,
        userId: other,
        kind: "message",
        section: isManagerSide ? undefined : "my_job",
        title: "New comment on an announcement",
        body: text.slice(0, 120),
        href: teamMessageHref(isManagerSide, c.id),
        idempotencyKey: `team-ann-comment:${message.id}:u:${other}`,
        channels: ["in_app"],
      });
    }
    await recordAuditEvent({ orgId: c.orgId, actorId: user.id, action: "team_message.announcement_comment", targetType: "team_conversation", targetId: c.id, detail: announcementId });
    revalidatePath("/candidate/messages");
    revalidatePath("/employer/messages");
  });
}

export async function sendTeamComposer(formData: FormData): Promise<ActionResult> {
  const files = formData.getAll("file").filter((file): file is File => file instanceof File && file.size > 0);
  const reply = String(formData.get("replyToId") ?? "");
  return postTeamMessage(
    String(formData.get("conversationId") ?? ""),
    String(formData.get("body") ?? ""),
    String(formData.get("clientId") ?? ""),
    reply || undefined,
    files,
  );
}

function changeTeamMessage(
  conversationId: string,
  messageId: string,
  change: (message: MutableMessage, userId: string, nowIso: string) => void,
): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const user = await me();
    const { c } = await mine(conversationId, user.id);
    const message = c.messages.find((m) => m.id === messageId);
    if (!message) throw new UserFacingError("That message is no longer in this chat.");
    const at = now();
    const draft = {
      ...message,
      reactions: message.reactions ? [...message.reactions] : undefined,
      attachments: message.attachments ? [...message.attachments] : undefined,
    };
    try {
      change(asMutable(draft), user.id, at);
    } catch (err) {
      throw new UserFacingError(err instanceof Error ? err.message : "That message couldn't be updated.");
    }
    await getTeamMessagingRepo().updateTeamMessage(c.id, draft);
    revalidatePath("/candidate/messages");
    revalidatePath("/employer/messages");
  });
}

export async function editTeamMessage(conversationId: string, messageId: string, body: string): Promise<ActionResult> {
  return changeTeamMessage(conversationId, messageId, (message, userId, at) => applyEdit(message, userId, body, at));
}

export async function unsendTeamMessage(conversationId: string, messageId: string): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const user = await me();
    const { c } = await mine(conversationId, user.id);
    const message = c.messages.find((m) => m.id === messageId);
    if (!message) throw new UserFacingError("That message is no longer in this chat.");
    const at = now();
    const draft = {
      ...message,
      reactions: message.reactions ? [...message.reactions] : undefined,
      attachments: message.attachments ? [...message.attachments] : undefined,
    };
    let removed: ChatAttachment[] = [];
    try {
      removed = applyUnsend(asMutable(draft), user.id, at);
    } catch (err) {
      throw new UserFacingError(err instanceof Error ? err.message : "That message couldn't be unsent.");
    }
    await getTeamMessagingRepo().updateTeamMessage(c.id, draft);
    for (const item of removed) await deleteChatAttachment(item.storageKey);
    revalidatePath("/candidate/messages");
    revalidatePath("/employer/messages");
  });
}

export async function togglePinTeamMessage(conversationId: string, messageId: string): Promise<ActionResult> {
  return changeTeamMessage(conversationId, messageId, (message) => {
    applyPin(message);
  });
}

export async function toggleTeamReaction(conversationId: string, messageId: string, emoji: string): Promise<ActionResult> {
  return changeTeamMessage(conversationId, messageId, (message, userId) => applyReaction(message, userId, emoji));
}

export async function forwardTeamMessage(conversationId: string, messageId: string, targetConversationId: string): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const user = await me();
    const { c: sourceRoom } = await mine(conversationId, user.id);
    const source = sourceRoom.messages.find((m) => m.id === messageId);
    if (!source || source.unsentAt) throw new UserFacingError("That message can't be forwarded.");
    const { c: target } = await mine(targetConversationId, user.id);
    if (target.id === sourceRoom.id) throw new UserFacingError("Choose a different chat.");
    const copies: ChatAttachment[] = [];
    const targetFolder = chatAttachmentFolderId(target.orgId, target.id);
    for (const item of source.attachments ?? []) {
      const copied = await copyAuthorizedChatFile(item.storageKey, targetFolder);
      if (copied) copies.push({ ...item, id: newId("att"), storageKey: copied.storageKey });
    }
    const at = now();
    await getTeamMessagingRepo().appendTeamMessage(target.id, {
      id: newId("msg"),
      senderUserId: user.id,
      body: source.body,
      at,
      forwarded: true,
      attachments: copies.length ? copies : undefined,
    });
    await getTeamMessagingRepo().updateTeamConversationMeta(target.id, {
      lastReadBy: { ...target.lastReadBy, [user.id]: at },
      updatedAt: at,
    });
    revalidatePath("/candidate/messages");
    revalidatePath("/employer/messages");
  });
}
