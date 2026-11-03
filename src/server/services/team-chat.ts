import "server-only";
import type { TeamConversation } from "@/lib/domain/workforce";
import type { DemoState } from "@/server/demo/state";
import { wf } from "./workforce";

/**
 * Workplace team messaging authorisation. Access comes from ACTIVE EMPLOYMENT
 * in the organisation or from being an org member (manager) — never from a
 * candidate/application relationship. Ended employments lose access.
 */
export function teamConversations(state: DemoState): TeamConversation[] {
  wf(state);
  state.teamConversations ??= [];
  return state.teamConversations;
}

export function isOrgMember(state: DemoState, orgId: string, userId: string): boolean {
  return (state.members ?? []).some((m) => m.orgId === orgId && m.userId === userId);
}

export function activeEmployeeAt(state: DemoState, orgId: string, userId: string) {
  return (state.employees ?? []).find((e) => e.orgId === orgId && e.userId === userId && e.status === "active");
}

export function canUseTeamChat(state: DemoState, orgId: string, userId: string): boolean {
  return isOrgMember(state, orgId, userId) || !!activeEmployeeAt(state, orgId, userId);
}

/**
 * Room-level access, rechecked against CURRENT records on every list, open,
 * send and notification. Historical membership alone never suffices:
 * - workplace rooms require current assignment to that workplace (org
 *   members/managers exempt), so a site transfer revokes the old site's room;
 * - ended employment (without membership) revokes everything.
 */
export function canAccessRoom(state: DemoState, c: TeamConversation, userId: string): boolean {
  if (!c.memberUserIds.includes(userId)) return false;
  if (!canUseTeamChat(state, c.orgId, userId)) return false;
  if (c.kind === "workplace") {
    if (isOrgMember(state, c.orgId, userId)) return true;
    const emp = activeEmployeeAt(state, c.orgId, userId);
    return !!emp && !!c.workplaceId && emp.workplaceIds.includes(c.workplaceId);
  }
  return true;
}

/**
 * People this user may start a direct conversation with inside one
 * organisation. Coworker DMs require a SHARED WORKPLACE; org members
 * (managers) can reach any active employee, and any employee can reach the
 * management team. No candidate/application contacts ever appear.
 */
export function teamPeople(state: DemoState, orgId: string, userId: string): { userId: string; name: string; role: string }[] {
  const out = new Map<string, { userId: string; name: string; role: string }>();
  const actorIsMember = isOrgMember(state, orgId, userId);
  const actorEmp = activeEmployeeAt(state, orgId, userId);
  for (const e of state.employees ?? []) {
    if (e.orgId !== orgId || !e.userId || e.status !== "active" || e.userId === userId) continue;
    const sharesWorkplace = !!actorEmp && e.workplaceIds.some((w) => actorEmp.workplaceIds.includes(w));
    if (!actorIsMember && !sharesWorkplace) continue;
    out.set(e.userId, { userId: e.userId, name: e.fullName, role: e.roleTitle });
  }
  for (const m of state.members ?? []) {
    if (m.orgId !== orgId || m.userId === userId || out.has(m.userId)) continue;
    const u = state.users.find((x) => x.id === m.userId);
    if (u) out.set(m.userId, { userId: m.userId, name: u.name, role: "Manager/team" });
  }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function visibleTeamConversations(state: DemoState, userId: string): TeamConversation[] {
  return teamConversations(state)
    .filter((c) => canAccessRoom(state, c, userId))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function unreadTeamCount(c: TeamConversation, userId: string): number {
  const since = c.lastReadBy[userId] ?? "1970-01-01T00:00:00.000Z";
  return c.messages.filter((m) => m.at > since && m.senderUserId !== userId).length;
}

/** Direct rooms are deduplicated by organisation + the sorted member pair. */
export function directRoomKey(orgId: string, a: string, b: string): string {
  return `${orgId}:${[a, b].sort().join("+")}`;
}

/** Default page size for team message history (newest slice first). */
export const TEAM_MESSAGE_PAGE = 50;

/**
 * Slice messages for the thread pane. When `beforeMessageId` is set, returns
 * the page of messages strictly older than that id (for "Load earlier").
 */
export function sliceTeamMessages(
  messages: TeamConversation["messages"],
  opts: { beforeMessageId?: string; limit?: number } = {},
): { page: TeamConversation["messages"]; hasEarlier: boolean } {
  const limit = opts.limit ?? TEAM_MESSAGE_PAGE;
  let end = messages.length;
  if (opts.beforeMessageId) {
    const idx = messages.findIndex((m) => m.id === opts.beforeMessageId);
    if (idx <= 0) return { page: [], hasEarlier: false };
    end = idx;
  }
  const start = Math.max(0, end - limit);
  return { page: messages.slice(start, end), hasEarlier: start > 0 };
}
