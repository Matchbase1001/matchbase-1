"use server";

/**
 * Team chat and announcements for the phone app, on top of the website's
 * team chat (same rooms, same access rules, same notifications). Rooms:
 * one per workplace (everyone working there and the managers), direct
 * messages, and groups. Announcements are pinned messages in a workplace room.
 */
import type { TeamConversation } from "@/lib/domain/workforce";
import { getSessionUser, requireEmployer } from "@/server/auth/session";
import { getTeamMessagingRepo } from "@/server/db";
import { loadOrgWorkplaces, loadTeamAuthSnapshot } from "@/server/queries/messaging-auth";
import { listEmploymentsForUser } from "@/server/queries/workplace";
import { canAccessRoomOnSnapshot, messageableTeamOnSnapshot } from "@/server/services/team-chat";
import { markTeamRead, openTeamDirect, openTeamWorkplace, sendTeamMessage, togglePinTeamMessage } from "./team-chat";
import { run, UserFacingError, type ActionResult } from "./result";
import { joinWorkplaceRoomIfEligible } from "@/server/services/team-chat-join";
import { blockedBy, emailReportToSupport, setBlocked } from "@/server/chat-safety";
import { emitNotification as emitNotification, recordAuditEvent } from "@/server/services/notifications";
import { loadOrganisationBrief } from "@/server/queries/workplace";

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
  const orgIds = new Set<string>([...employments.filter((e) => e.status === "active").map((e) => e.orgId), ...(ctx?.memberships ?? []).map((m) => m.org.id)]);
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
    for (const e of employments.filter((x) => x.status === "active")) {
      const places = await loadOrgWorkplaces(e.orgId).catch(() => []);
      for (const wp of e.workplaceIds) {
        const label = (places as { id: string; label?: string }[]).find((p) => p.id === wp)?.label ?? "Team";
        await openTeamWorkplace(e.orgId, wp, label).catch(() => undefined);
      }
    }
    const repo = getTeamMessagingRepo();
    const blocked = new Set(await blockedBy(user.id));
    const rooms = [];
    const announcements = [];
    const people = [];
    for (const orgId of orgIds) {
      const snap = await loadTeamAuthSnapshot(orgId);
      const names = nameMap(snap);
      for (const p of messageableTeamOnSnapshot(snap, orgId, user.id)) if (p.hasLogin && !blocked.has(p.id)) people.push({ orgId, userId: p.id, name: p.name, role: p.role });
      for (const c of await repo.listTeamConversations({ orgId })) {
        if (!canAccessRoomOnSnapshot(snap, c, user.id)) continue;
        if (c.kind === "direct" && c.memberUserIds.some((u) => u !== user.id && blocked.has(u))) continue;
        const annIds = new Set(c.messages.filter((m) => m.body.startsWith(ANNOUNCE)).map((m) => m.id));
        const live = c.messages.filter((m) => !m.unsentAt && !(m.replyToId && annIds.has(m.replyToId)) && (!blocked.has(m.senderUserId) || m.body.startsWith(ANNOUNCE)));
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
            announcements.push({
              conversationId: c.id,
              messageId: m.id,
              room: roomTitle(c, user.id, names),
              body: m.body.slice(ANNOUNCE.length),
              at: m.at,
              by: names.get(m.senderUserId) ?? "Manager",
              comments: c.messages.filter((x) => x.replyToId === m.id && !x.unsentAt).length,
            });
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
    const repo = getTeamMessagingRepo();
    let c = await repo.getTeamConversation(input.conversationId);
    if (!c && (await joinWorkplaceRoomIfEligible(input.conversationId, user.id))) c = await repo.getTeamConversation(input.conversationId);
    const snap = await loadTeamAuthSnapshot(c?.orgId);
    if (!c || !canAccessRoomOnSnapshot(snap, c, user.id)) throw new UserFacingError("Conversation not found.");
    const names = nameMap(snap);
    const blocked = new Set(await blockedBy(user.id));
    const otherUserId = c.kind === "direct" ? c.memberUserIds.find((u) => u !== user.id) : undefined;
    // Messages from people I blocked are hidden. Manager announcements still show: they're about work.
    const annIds = new Set(c.messages.filter((m) => m.body.startsWith(ANNOUNCE)).map((m) => m.id));
    let list = c.messages.filter((m) => !m.unsentAt && !(m.replyToId && annIds.has(m.replyToId)) && (!blocked.has(m.senderUserId) || m.body.startsWith(ANNOUNCE)));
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
      otherUserId,
      blocked: otherUserId ? blocked.has(otherUserId) : false,
      hasEarlier: list.length > page.length,
      messages: page.map((m) => ({
        id: m.id,
        senderUserId: m.senderUserId,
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
    const c = await getTeamMessagingRepo().getTeamConversation(room.data!.conversationId);
    const msg = c?.messages.find((m) => m.clientId === clientId);
    if (msg && !msg.pinned) await togglePinTeamMessage(c!.id, msg.id).catch(() => undefined);
    return { conversationId: room.data!.conversationId };
  });
}

/** Report a message to the business's managers and to Matchbase support. */
export async function reportChatMessage(input: { conversationId: string; messageId: string; reason?: string }) {
  return run(async () => {
    const user = await me();
    const repo = getTeamMessagingRepo();
    const c = await repo.getTeamConversation(input.conversationId);
    const snap = await loadTeamAuthSnapshot(c?.orgId);
    if (!c || !canAccessRoomOnSnapshot(snap, c, user.id)) throw new UserFacingError("Conversation not found.");
    const m = c.messages.find((x) => x.id === input.messageId);
    if (!m) throw new UserFacingError("Message not found.");
    if (m.senderUserId === user.id) throw new UserFacingError("You can't report your own message.");
    const names = nameMap(snap);
    const reason = (input.reason ?? "").trim().slice(0, 300);
    // Everyone on the business side (owners and managers), except the person reported.
    const managers = snap.members.filter((x) => x.orgId === c.orgId && x.userId !== m.senderUserId && x.userId !== user.id);
    for (const x of managers) {
      await emitNotification({
        orgId: c.orgId,
        userId: x.userId,
        kind: "message",
        title: "A team message was reported",
        body: `${names.get(user.id) ?? "Someone"} reported a message from ${names.get(m.senderUserId) ?? "a team member"}${reason ? `: ${reason}` : "."}`,
        href: `/employer/messages?team=${encodeURIComponent(c.id)}`,
        idempotencyKey: `team-report:${m.id}:${user.id}:u:${x.userId}`,
        channels: ["in_app"],
      }).catch(() => undefined);
    }
    await recordAuditEvent({ orgId: c.orgId, actorId: user.id, action: "team_message.reported", targetType: "team_conversation", targetId: c.id, detail: `${m.id}${reason ? ` · ${reason}` : ""}` }).catch(() => undefined);
    const orgName = (await loadOrganisationBrief(c.orgId).catch(() => null))?.name ?? c.orgId;
    await emailReportToSupport({ orgName, reporter: names.get(user.id) ?? user.email, sender: names.get(m.senderUserId) ?? m.senderUserId, body: m.body, reason, at: m.at });
    return { ok: true };
  });
}

/** Block or unblock a person: their messages are hidden for me and they can't message me directly. */
export async function blockChatUser(input: { userId: string; block: boolean }) {
  return run(async () => {
    const user = await me();
    if (input.userId === user.id) throw new UserFacingError("You can't block yourself.");
    await setBlocked(user.id, input.userId, input.block);
    return { blocked: input.block };
  });
}

/** Bulletin board: every announcement in the workplaces I belong to, newest first, with comment counts. */
export async function announcementBoard() {
  return run(async () => {
    const user = await me();
    const { orgIds } = await myOrgs(user.id, user.candidateId);
    const repo = getTeamMessagingRepo();
    const items = [];
    for (const orgId of orgIds) {
      const snap = await loadTeamAuthSnapshot(orgId);
      const names = nameMap(snap);
      for (const c of await repo.listTeamConversations({ orgId })) {
        if (c.kind !== "workplace" || !canAccessRoomOnSnapshot(snap, c, user.id)) continue;
        for (const m of c.messages.filter((x) => !x.unsentAt && x.body.startsWith(ANNOUNCE))) {
          const comments = c.messages.filter((x) => x.replyToId === m.id && !x.unsentAt);
          items.push({
            conversationId: c.id,
            messageId: m.id,
            room: roomTitle(c, user.id, names),
            body: m.body.slice(ANNOUNCE.length),
            at: m.at,
            by: names.get(m.senderUserId) ?? "Manager",
            pinned: !!m.pinned,
            comments: comments.length,
            lastCommentAt: comments.at(-1)?.at ?? null,
          });
        }
      }
    }
    items.sort((a, b) => b.at.localeCompare(a.at));
    const ctx = await requireEmployer("roster:edit").catch(() => null);
    return { items: items.slice(0, 200), canAnnounce: !!ctx };
  });
}

/** One announcement and its comments (oldest first). */
export async function announcementThread(input: { conversationId: string; messageId: string }) {
  return run(async () => {
    const user = await me();
    const repo = getTeamMessagingRepo();
    let c = await repo.getTeamConversation(input.conversationId);
    if (!c && (await joinWorkplaceRoomIfEligible(input.conversationId, user.id))) c = await repo.getTeamConversation(input.conversationId);
    const snap = await loadTeamAuthSnapshot(c?.orgId);
    if (!c || !canAccessRoomOnSnapshot(snap, c, user.id)) throw new UserFacingError("Announcement not found.");
    const m = c.messages.find((x) => x.id === input.messageId && !x.unsentAt && x.body.startsWith(ANNOUNCE));
    if (!m) throw new UserFacingError("Announcement not found.");
    const names = nameMap(snap);
    const blocked = new Set(await blockedBy(user.id));
    const comments = c.messages.filter((x) => x.replyToId === m.id && !x.unsentAt && !blocked.has(x.senderUserId));
    return {
      conversationId: c.id,
      room: roomTitle(c, user.id, names),
      announcement: { id: m.id, body: m.body.slice(ANNOUNCE.length), at: m.at, by: names.get(m.senderUserId) ?? "Manager", mine: m.senderUserId === user.id },
      comments: comments.map((x) => ({ id: x.id, senderUserId: x.senderUserId, body: x.body, at: x.at, mine: x.senderUserId === user.id, senderName: x.senderUserId === user.id ? "You" : (names.get(x.senderUserId) ?? "Team") })),
    };
  });
}

export async function commentOnAnnouncementApp(input: { conversationId: string; messageId: string; body: string; clientId: string }) {
  const { commentOnAnnouncement } = await import("./team-chat");
  return commentOnAnnouncement(input.conversationId, input.messageId, input.body, input.clientId);
}
