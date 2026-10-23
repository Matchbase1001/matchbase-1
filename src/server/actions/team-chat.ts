"use server";

import { revalidatePath } from "next/cache";
import { getSessionUser } from "@/server/auth/session";
import { commit } from "@/server/demo/store";
import { newId } from "@/server/util/ids";
import { run, UserFacingError, type ActionResult } from "./result";
import { wf } from "@/server/services/workforce";
import { canAccessRoom, canUseTeamChat, directRoomKey, teamConversations, teamPeople } from "@/server/services/team-chat";
import { notify } from "@/server/services/audit";
import type { TeamConversation } from "@/lib/domain/workforce";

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
        href: isManagerSide ? "/employer/messages/team" : "/candidate/employee?view=team",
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
