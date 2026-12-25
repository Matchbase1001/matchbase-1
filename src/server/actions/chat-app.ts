"use server";

/**
 * Team chat and announcements for the phone app, on top of the website's
 * team chat (same rooms, same access rules, same notifications). Rooms:
 * one per workplace (everyone working there and the managers), direct
 * messages, and groups. Announcements are pinned messages in a workplace room.
 */
import type { TeamConversation } from "@/lib/domain/workforce";
import { getSessionUser, requireEmployer } from "@/server/auth/session";
import { getMessagingRepo } from "@/server/db";
import { loadOrgWorkplaces, loadTeamAuthSnapshot } from "@/server/queries/messaging-auth";
import { listEmploymentsForUser } from "@/server/queries/workplace";
import { canAccessRoomOnSnapshot, messageableTeamOnSnapshot } from "@/server/services/team-chat";
import { markTeamRead, openTeamDirect, openTeamWorkplace, sendTeamMessage, togglePinTeamMessage } from "./team-chat";
import { run, UserFacingError, type ActionResult } from "./result";
import { joinWorkplaceRoomIfEligible } from "@/server/services/team-chat-join";

const ANNOUNCE = "📣 ";

async function me() {
  const s = await getSessionUser();
  if (!s) throw new UserFacingError("Sign in required.");
  return s.user;
}

/** Organisations this person can chat in: where they work, and where they manage. */
async function myOrgs(userId: string, candidateId?: string) {
  const employments = await listEmploymentsForUser(userId, { candidateId }).catch(() => []);
  const ctx = await requireEmployer("roster:view").catch(() => null);
  const orgIds = new Set<string>([...employments.filter((e) => e.status === "active" || e.status === "onboarding").map((e) => e.orgId), ...(ctx?.memberships ?? []).map((m) => m.org.id)]);
  const names = new Map<string, string>((ctx?.memberships ?? []).map((m) => [m.org.id, m.org.name]));
  return { orgIds: [...orgIds], employments, names, ctx };
}

function nameMap(snap: Awaited<ReturnType<typeof loadTeamAuthSnapshot>>) {
  const m = new Map<string, string>();
  for (const u of snap.users) m.set(u.id, u.name);
  for (const e of snap.employees) if (e.userId) m.set(e.userId, e.fullName);
  return m;
}

function roomTitle(c: TeamConversation, me: string, names: Map<string, string>) {
  if (c.kind === "direct") return names.get(c.memberUserIds.find((u) => u !== me) ?? "") ?? "Direct message";
  return c.title || (c.kind === "workplace" ? "Workplace" : "Group");
}

/** Rooms I can see, newest first, with unread counts and pinned announcements. */
export async function myTeamChats(): Promise<ActionResult<{ rooms: unknown[]; announcements: unknown[]; people: unknown[] }>> {
  return run(async () => {
    const user = await me();
    const { orgIds, employments } = await myOrgs(user.id, user.candidateId);
    // Make sure each workplace I work at has its room.
    for (const e of employments.filter((x) => x.status === "active" || x.status === "onboarding")) {
      const places = await loadOrgWorkplaces(e.orgId).catch(() => []);
      for (const wp of e.workplaceIds) {
        const label = (places as { id: string; label?: string }[]).find((p) => p.id === wp)?.label ?? "Team";
        await openTeamWorkplace(e.orgId, wp, label).catch(() => undefined);
      }
    }
    const repo = getMessagingRepo();
    const rooms = [];
    const announcements = [];
    const people = [];
    for (const orgId of orgIds) {
      const snap = await loadTeamAuthSnapshot(orgId);
      const names = nameMap(snap);
      for (const p of messageableTeamOnSnapshot(snap, orgId, user.id)) if (p.hasLogin) people.push({ orgId, userId: p.id, name: p.name, role: p.role });
      for (const c of await repo.listTeamConversations({ orgId })) {
        if (!canAccessRoomOnSnapshot(snap, c, user.id)) continue;
        const live = c.messages.filter((m) => !m.unsentAt);
        const last = live.at(-1);
        const readAt = c.lastReadBy?.[user.id] ?? "";
        rooms.push({
          conversationId: c.id,
          orgId,
          kind: c.kind,
          title: roomTitle(c, user.id, names),
          lastMessage: last ? { body: last.body.slice(0, 140), at: last.at, senderName: last.senderUserId === user.id ? "You" : (names.get(last.senderUserId) ?? "Team") } : null,
          unread: live.filter((m) => m.senderUserId !== user.id && m.at > readAt).length,
          updatedAt: last?.at ?? "",
        });
        if (c.kind === "workplace")
          for (const m of live.filter((x) => x.pinned && x.body.startsWith(ANNOUNCE)).slice(-3))
            announcements.push({ conversationId: c.id, messageId: m.id, room: roomTitle(c, user.id, names), body: m.body.slice(ANNOUNCE.length), at: m.at, by: names.get(m.senderUserId) ?? "Manager" });
      }
    }
    rooms.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    announcements.sort((a, b) => b.at.localeCompare(a.at));
    return { rooms, announcements: announcements.slice(0, 10), people };
  });
}

/** The latest messages in one room (oldest first). Marks the room read. */
export async function teamChatMessages(input: { conversationId: string; before?: string }) {
  return run(async () => {
    const user = await me();
    const repo = getMessagingRepo();
    let c = await repo.getTeamConversation(input.conversationId);
    if (!c && (await joinWorkplaceRoomIfEligible(input.conversationId, user.id))) c = await repo.getTeamConversation(input.conversationId);
    const snap = await loadTeamAuthSnapshot(c?.orgId);
    if (!c || !canAccessRoomOnSnapshot(snap, c, user.id)) throw new UserFacingError("Conversation not found.");
    const names = nameMap(snap);
    let list = c.messages.filter((m) => !m.unsentAt);
    if (input.before) {
      const i = list.findIndex((m) => m.id === input.before);
      list = i > 0 ? list.slice(0, i) : [];
    }
    const page = list.slice(-50);
    await markTeamRead(c.id).catch(() => undefined);
    return {
      conversationId: c.id,
      title: roomTitle(c, user.id, names),
      kind: c.kind,
      hasEarlier: list.length > page.length,
      messages: page.map((m) => ({
        id: m.id,
        body: m.body,
        at: m.at,
        mine: m.senderUserId === user.id,
        senderName: m.senderUserId === user.id ? "You" : (names.get(m.senderUserId) ?? "Team"),
        pinned: !!m.pinned,
        announcement: m.body.startsWith(ANNOUNCE),
        attachments: (m.attachments ?? []).map((a) => ({ fileName: a.fileName, kind: a.kind })),
      })),
    };
  });
}

export async function sendChatMessage(input: { conversationId: string; body: string; clientId: string }) {
  return sendTeamMessage(input.conversationId, input.body, input.clientId);
}

export async function startDirectChat(input: { orgId: string; userId: string }) {
  return openTeamDirect(input.orgId, input.userId);
}

/** Manager: post an announcement to everyone at a workplace (pinned, and everyone is notified). */
export async function postAnnouncement(input: { workplaceId: string; body: string }) {
  return run(async () => {
    const ctx = await requireEmployer("roster:edit");
    const place = (ctx.org.workplaces ?? []).find((w) => w.id === input.workplaceId);
    if (!place) throw new UserFacingError("Workspace not found.");
    const body = input.body.trim();
    if (!body) throw new UserFacingError("Write the announcement first.");
    const room = await openTeamWorkplace(ctx.org.id, place.id, place.label);
    if (!room.ok) throw new UserFacingError(room.error);
    const clientId = `ann_${Date.now().toString(36)}`;
    const sent = await sendTeamMessage(room.data!.conversationId, `${ANNOUNCE}${body}`, clientId);
    if (!sent.ok) throw new UserFacingError(sent.error);
    const c = await getMessagingRepo().getTeamConversation(room.data!.conversationId);
    const msg = c?.messages.find((m) => m.clientId === clientId);
    if (msg && !msg.pinned) await togglePinTeamMessage(c!.id, msg.id).catch(() => undefined);
    return { conversationId: room.data!.conversationId };
  });
}
