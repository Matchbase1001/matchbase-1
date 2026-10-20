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

export function canUseTeamChat(state: DemoState, orgId: string, userId: string): boolean {
  const isMember = (state.members ?? []).some((m) => m.orgId === orgId && m.userId === userId);
  const isActiveEmployee = (state.employees ?? []).some((e) => e.orgId === orgId && e.userId === userId && e.status === "active");
  return isMember || isActiveEmployee;
}

/** People this user may start a direct conversation with inside one organisation: active coworkers + org members. No candidate/application contacts. */
export function teamPeople(state: DemoState, orgId: string, userId: string): { userId: string; name: string; role: string }[] {
  const out = new Map<string, { userId: string; name: string; role: string }>();
  for (const e of state.employees ?? []) {
    if (e.orgId === orgId && e.userId && e.status === "active" && e.userId !== userId) out.set(e.userId, { userId: e.userId, name: e.fullName, role: e.roleTitle });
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
    .filter((c) => c.memberUserIds.includes(userId) && canUseTeamChat(state, c.orgId, userId))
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
