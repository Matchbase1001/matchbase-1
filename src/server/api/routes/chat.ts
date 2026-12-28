import "server-only";
import { z } from "zod";
import { announcementBoard, announcementThread, blockChatUser, commentOnAnnouncementApp, myTeamChats, postAnnouncement, reportChatMessage, sendChatMessage, startDirectChat, teamChatMessages } from "@/server/actions/chat-app";
import { getSessionUser } from "@/server/auth/session";
import { createChecklist, removeChecklist, tickChecklistItem, todaysChecklists } from "@/server/actions/checklists";
import { isPushToken, removePushToken, savePushToken } from "@/server/services/push";
import { ApiError, parseBody, parseQuery, unwrap } from "../http";
import { route } from "../router";

/** Team chat, announcements and phone push registration for the app. */
export const chatRoutes = [
  route("GET", "/teams/chat", async () => unwrap(await myTeamChats())),
  route("GET", "/teams/chat/:id", async (c) => {
    const q = parseQuery(c.query, z.object({ before: z.string().max(80).optional() }));
    return unwrap(await teamChatMessages({ conversationId: c.params.id!, before: q.before }));
  }),
  route("POST", "/teams/chat/:id", async (c) => {
    const body = await parseBody(c.req, z.object({ body: z.string().trim().min(1).max(4000), clientId: z.string().min(4).max(80) }));
    unwrap(await sendChatMessage({ conversationId: c.params.id!, ...body }));
    return { ok: true };
  }),
  route("GET", "/teams/announcements", async () => unwrap(await announcementBoard())),
  route("GET", "/teams/announcements/:conversationId/:messageId", async (c) => unwrap(await announcementThread({ conversationId: c.params.conversationId!, messageId: c.params.messageId! }))),
  route("POST", "/teams/announcements/:conversationId/:messageId/comments", async (c) => {
    const body = await parseBody(c.req, z.object({ body: z.string().trim().min(1).max(2000), clientId: z.string().min(4).max(80) }));
    unwrap(await commentOnAnnouncementApp({ conversationId: c.params.conversationId!, messageId: c.params.messageId!, ...body }));
    return { ok: true };
  }),
  route("POST", "/teams/chat/:id/report", async (c) => {
    const body = await parseBody(c.req, z.object({ messageId: z.string().min(1).max(80), reason: z.string().max(300).optional() }));
    return unwrap(await reportChatMessage({ conversationId: c.params.id!, ...body }));
  }),
  route("POST", "/teams/chat-block", async (c) => {
    const body = await parseBody(c.req, z.object({ userId: z.string().min(1).max(80), block: z.boolean() }));
    return unwrap(await blockChatUser(body));
  }),
  route("POST", "/teams/chat-direct", async (c) => {
    const body = await parseBody(c.req, z.object({ orgId: z.string().min(1), userId: z.string().min(1) }));
    return unwrap(await startDirectChat(body));
  }),
  route("POST", "/employer/teams/announcements", async (c) => {
    const body = await parseBody(c.req, z.object({ workplaceId: z.string().min(1), body: z.string().trim().min(1).max(2000) }));
    return unwrap(await postAnnouncement(body));
  }),
  route("POST", "/me/push-token", async (c) => {
    const session = await getSessionUser();
    if (!session) throw new ApiError(401, "unauthenticated", "Sign in required.");
    const body = await parseBody(c.req, z.object({ token: z.string().max(200), platform: z.enum(["ios", "android", "web"]).default("ios") }));
    if (!isPushToken(body.token)) throw new ApiError(400, "bad_request", "That isn't a push token.");
    await savePushToken(session.user.id, body.token, body.platform).catch(() => undefined);
    return { ok: true };
  }),
  route("DELETE", "/me/push-token", async (c) => {
    const session = await getSessionUser();
    if (!session) throw new ApiError(401, "unauthenticated", "Sign in required.");
    const body = await parseBody(c.req, z.object({ token: z.string().max(200) }));
    await removePushToken(session.user.id, body.token).catch(() => undefined);
    return { ok: true };
  }),
  // Checklists -------------------------------------------------------------------
  route("GET", "/teams/checklists", async (c) => unwrap(await todaysChecklists(parseQuery(c.query, z.object({ workplaceId: z.string().max(80).optional() }))))),
  route("POST", "/teams/checklists/:id/tick", async (c) => {
    const body = await parseBody(c.req, z.object({ index: z.number().int().min(0).max(100), done: z.boolean() }));
    unwrap(await tickChecklistItem({ checklistId: c.params.id!, ...body }));
    return { ok: true };
  }),
  route("POST", "/employer/teams/checklists", async (c) => {
    const body = await parseBody(c.req, z.object({ workplaceId: z.string().min(1), title: z.string().max(80), items: z.array(z.string().max(200)).max(40) }));
    return unwrap(await createChecklist(body));
  }),
  route("POST", "/employer/teams/checklists/:id/delete", async (c) => {
    unwrap(await removeChecklist({ checklistId: c.params.id! }));
    return { ok: true };
  }),
];
