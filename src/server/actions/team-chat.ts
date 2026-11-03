"use server";

import { revalidatePath } from "next/cache";
import { applyEdit, applyPin, applyReaction, applyUnsend, MAX_CHAT_FILES, MAX_MESSAGE_CHARS, messagePreview, type ChatAttachment, type MutableMessage } from "@/lib/chat/message";
import { employeeTeamHref, employerTeamMessagesHref } from "@/lib/workforce/workplace-hrefs";
import { getSessionUser } from "@/server/auth/session";
import { commit } from "@/server/demo/store";
import { copyChatFile, deleteStoredDocument, storeChatUpload, UploadError } from "@/server/services/storage";
import { newId } from "@/server/util/ids";
import { run, UserFacingError, type ActionResult } from "./result";
import { wf } from "@/server/services/workforce";
import { canAccessRoom, canUseTeamChat, directRoomKey, sliceTeamMessages, teamConversations, teamPeople } from "@/server/services/team-chat";
import { notify } from "@/server/services/audit";
import { buildThreadMessage, everyoneElseReadAt, type ThreadMessage } from "@/lib/chat/message";
import type { TeamConversation } from "@/lib/domain/workforce";

function teamMessageHref(isManagerSide: boolean, conversationId: string) {
  return isManagerSide
    ? employerTeamMessagesHref({ conversationId })
    : employeeTeamHref({ conversationId });
}

const now = () => new Date().toISOString();

async function me() {
  const session = await getSessionUser();
  if (!session) throw new UserFacingError("Sign in required.");
  return session.user;
}

function mine(state: ReturnType<typeof wf>, conversationId: string, userId: string): TeamConversation {
  const c = teamConversations(state).find((x) => x.id === conversationId);
  // Guessed IDs get the same answer as missing ones: no tenant/site leaks.
  // Room access is rechecked against CURRENT assignment/employment, so a
  // transferred or offboarded member loses the room immediately.
  if (!c || !canAccessRoom(state, c, userId)) throw new UserFacingError("Conversation not found.");
  return c;
}

/** Start (or reopen) a direct conversation with a coworker/manager in one of MY organisations. Deduplicated. */
export async function openTeamDirect(orgId: string, otherUserId: string): Promise<ActionResult<{ conversationId: string }>> {
  return run(async () => {
    const user = await me();
    const state = wf();
    if (!canUseTeamChat(state, orgId, user.id)) throw new UserFacingError("You do not have workplace access to this organisation.");
    const people = teamPeople(state, orgId, user.id);
    if (!people.some((p) => p.userId === otherUserId)) throw new UserFacingError("That person is not an active coworker or team member here.");
    const key = directRoomKey(orgId, user.id, otherUserId);
    const existing = teamConversations(state).find((c) => c.kind === "direct" && directRoomKey(c.orgId, c.memberUserIds[0]!, c.memberUserIds[1]!) === key);
    if (existing) return { conversationId: existing.id };
    const c: TeamConversation = { id: newId("tch"), orgId, kind: "direct", memberUserIds: [user.id, otherUserId], messages: [], lastReadBy: { [user.id]: now() }, createdAt: now(), updatedAt: now() };
    teamConversations(state).unshift(c);
    commit();
    revalidatePath("/candidate/messages");
    revalidatePath("/employer/messages");
    return { conversationId: c.id };
  });
}

/** Open (or join) the workplace group room for a workplace the user is assigned to / manages. */
export async function openTeamWorkplace(orgId: string, workplaceId: string, title: string): Promise<ActionResult<{ conversationId: string }>> {
  return run(async () => {
    const user = await me();
    const state = wf();
    if (!canUseTeamChat(state, orgId, user.id)) throw new UserFacingError("You do not have workplace access to this organisation.");
    const isManager = (state.members ?? []).some((m) => m.orgId === orgId && m.userId === user.id);
    const assigned = (state.employees ?? []).some((e) => e.orgId === orgId && e.userId === user.id && e.status === "active" && e.workplaceIds.includes(workplaceId));
    if (!isManager && !assigned) throw new UserFacingError("You are not assigned to this workplace.");
    const existing = teamConversations(state).find((c) => c.kind === "workplace" && c.orgId === orgId && c.workplaceId === workplaceId);
    if (existing) {
      if (!existing.memberUserIds.includes(user.id)) existing.memberUserIds.push(user.id);
      commit();
      return { conversationId: existing.id };
    }
    const members = new Set<string>([user.id]);
    for (const e of state.employees ?? []) if (e.orgId === orgId && e.userId && e.status === "active" && e.workplaceIds.includes(workplaceId)) members.add(e.userId);
    for (const m of state.members ?? []) if (m.orgId === orgId) members.add(m.userId);
    const c: TeamConversation = { id: newId("tch"), orgId, kind: "workplace", workplaceId, title: title || "Workplace", memberUserIds: [...members], messages: [], lastReadBy: { [user.id]: now() }, createdAt: now(), updatedAt: now() };
    teamConversations(state).unshift(c);
    commit();
    revalidatePath("/candidate/messages");
    revalidatePath("/employer/messages");
    return { conversationId: c.id };
  });
}

/** Send a message. Idempotent per clientId: a retried send never duplicates. In-app only — no SMS/push is claimed. */
export async function sendTeamMessage(conversationId: string, body: string, clientId: string): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const user = await me();
    const state = wf();
    const c = mine(state, conversationId, user.id);
    const text = body.trim();
    if (!text) throw new UserFacingError("Write a message first.");
    if (text.length > 4000) throw new UserFacingError("Message is too long.");
    if (clientId && c.messages.some((m) => m.clientId === clientId && m.senderUserId === user.id)) return; // retry-safe
    c.messages.push({ id: newId("msg"), senderUserId: user.id, body: text, at: now(), clientId: clientId || undefined });
    c.updatedAt = now();
    c.lastReadBy[user.id] = now();
    for (const other of c.memberUserIds) {
      if (other === user.id) continue;
      // Never deliver message previews to people whose access has ended
      // (transferred site, offboarded): recheck room access per recipient.
      if (!canAccessRoom(state, c, other)) continue;
      const isManagerSide = (state.members ?? []).some((m) => m.orgId === c.orgId && m.userId === other);
      notify({
        userId: other,
        kind: "message",
        section: isManagerSide ? undefined : "my_job",
        title: "New team message",
        body: text.slice(0, 120),
        href: teamMessageHref(isManagerSide, c.id),
      });
    }
    commit();
    revalidatePath("/candidate/messages");
    revalidatePath("/employer/messages");
  });
}

export async function markTeamRead(conversationId: string): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const user = await me();
    const state = wf();
    const c = mine(state, conversationId, user.id);
    c.lastReadBy[user.id] = now();
    commit();
  });
}

/** Load an older page of messages for a team conversation (beyond the initial last-50 slice). */
export async function loadEarlierTeamMessages(
  conversationId: string,
  beforeMessageId: string,
): Promise<ActionResult<{ messages: ThreadMessage[]; hasEarlier: boolean }>> {
  return run(async () => {
    const user = await me();
    const state = wf();
    const c = mine(state, conversationId, user.id);
    const { page, hasEarlier } = sliceTeamMessages(c.messages, { beforeMessageId });
    const nameOf = (id: string) =>
      state.users.find((u) => u.id === id)?.name ?? (state.employees ?? []).find((e) => e.userId === id)?.fullName ?? "Teammate";
    const peerReadAt = everyoneElseReadAt(c.memberUserIds, c.lastReadBy, user.id);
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
        }),
      ),
      hasEarlier,
    };
  });
}

function asMutable(message: TeamConversation["messages"][number]): MutableMessage {
  return message;
}

async function postTeamMessage(conversationId: string, body: string, clientId: string, replyToId: string | undefined, files: File[]): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const user = await me();
    const state = wf();
    const c = mine(state, conversationId, user.id);
    const text = body.trim();
    if (!text && files.length === 0) throw new UserFacingError("Write a message first.");
    if (text.length > MAX_MESSAGE_CHARS) throw new UserFacingError("Messages can be up to 2,000 characters.");
    if (files.length > MAX_CHAT_FILES) throw new UserFacingError("You can attach up to 4 files.");
    if (clientId && c.messages.some((m) => m.clientId === clientId && m.senderUserId === user.id)) return;
    if (replyToId && !c.messages.some((m) => m.id === replyToId)) throw new UserFacingError("That message is no longer in this chat.");

    const stored: ChatAttachment[] = [];
    try {
      for (const file of files) {
        const saved = await storeChatUpload(file, c.id);
        stored.push({ id: newId("att"), ...saved });
      }
    } catch (err) {
      for (const item of stored) deleteStoredDocument(item.storageKey);
      if (err instanceof UploadError) throw new UserFacingError(err.message);
      throw err;
    }

    c.messages.push({
      id: newId("msg"),
      senderUserId: user.id,
      body: text,
      at: now(),
      clientId: clientId || undefined,
      replyToId,
      attachments: stored.length ? stored : undefined,
    });
    c.updatedAt = now();
    c.lastReadBy[user.id] = now();
    const previewSource = text || messagePreview({ body: "", attachments: stored });
    for (const other of c.memberUserIds) {
      if (other === user.id) continue;
      if (!canAccessRoom(state, c, other)) continue;
      const isManagerSide = (state.members ?? []).some((m) => m.orgId === c.orgId && m.userId === other);
      notify({
        userId: other,
        kind: "message",
        section: isManagerSide ? undefined : "my_job",
        title: "New team message",
        body: previewSource.slice(0, 120),
        href: teamMessageHref(isManagerSide, c.id),
      });
    }
    commit();
    revalidatePath("/candidate/messages");
    revalidatePath("/employer/messages");
  });
}

export async function sendTeamComposer(formData: FormData): Promise<ActionResult> {
  const files = formData.getAll("file").filter((file): file is File => file instanceof File && file.size > 0);
  const reply = String(formData.get("replyToId") ?? "");
  return postTeamMessage(String(formData.get("conversationId") ?? ""), String(formData.get("body") ?? ""), String(formData.get("clientId") ?? ""), reply || undefined, files);
}

function changeTeamMessage(conversationId: string, messageId: string, change: (message: MutableMessage, userId: string, nowIso: string) => void): Promise<ActionResult> {
  return run(async (): Promise<undefined> => {
    const user = await me();
    const state = wf();
    const c = mine(state, conversationId, user.id);
    const message = c.messages.find((m) => m.id === messageId);
    if (!message) throw new UserFacingError("That message is no longer in this chat.");
    const at = now();
    try {
      change(asMutable(message), user.id, at);
    } catch (err) {
      throw new UserFacingError(err instanceof Error ? err.message : "That message couldn't be updated.");
    }
    c.updatedAt = at;
    commit();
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
    const state = wf();
    const c = mine(state, conversationId, user.id);
    const message = c.messages.find((m) => m.id === messageId);
    if (!message) throw new UserFacingError("That message is no longer in this chat.");
    const at = now();
    let removed: ChatAttachment[] = [];
    try {
      removed = applyUnsend(asMutable(message), user.id, at);
    } catch (err) {
      throw new UserFacingError(err instanceof Error ? err.message : "That message couldn't be unsent.");
    }
    for (const item of removed) deleteStoredDocument(item.storageKey);
    c.updatedAt = at;
    commit();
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
    const state = wf();
    const sourceRoom = mine(state, conversationId, user.id);
    const source = sourceRoom.messages.find((m) => m.id === messageId);
    if (!source || source.unsentAt) throw new UserFacingError("That message can't be forwarded.");
    const target = mine(state, targetConversationId, user.id);
    if (target.id === sourceRoom.id) throw new UserFacingError("Choose a different chat.");
    const copies: ChatAttachment[] = [];
    for (const item of source.attachments ?? []) {
      const copied = copyChatFile(item.storageKey, target.id);
      if (copied) copies.push({ ...item, id: newId("att"), storageKey: copied.storageKey });
    }
    const at = now();
    target.messages.push({
      id: newId("msg"),
      senderUserId: user.id,
      body: source.body,
      at,
      forwarded: true,
      attachments: copies.length ? copies : undefined,
    });
    target.updatedAt = at;
    target.lastReadBy[user.id] = at;
    commit();
    revalidatePath("/candidate/messages");
    revalidatePath("/employer/messages");
  });
}
