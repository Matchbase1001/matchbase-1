import type { TeamConversation } from "@/lib/domain/workforce";

/**
 * Mode-agnostic snapshot for workplace team-chat authorisation.
 * Demo and Supabase adapters project into this shape; never trust
 * historical room membership alone.
 */
export type TeamAuthMember = { orgId: string; userId: string };
export type TeamAuthEmployee = {
  orgId: string;
  userId?: string;
  status: string;
  workplaceIds: string[];
  fullName: string;
  roleTitle: string;
};
export type TeamAuthUser = { id: string; name: string };

export type TeamAuthSnapshot = {
  members: TeamAuthMember[];
  employees: TeamAuthEmployee[];
  users: TeamAuthUser[];
};

export function isOrgMember(snap: TeamAuthSnapshot, orgId: string, userId: string): boolean {
  return snap.members.some((m) => m.orgId === orgId && m.userId === userId);
}

export function activeEmployeeAt(snap: TeamAuthSnapshot, orgId: string, userId: string) {
  return snap.employees.find((e) => e.orgId === orgId && e.userId === userId && e.status === "active");
}

export function canUseTeamChat(snap: TeamAuthSnapshot, orgId: string, userId: string): boolean {
  return isOrgMember(snap, orgId, userId) || !!activeEmployeeAt(snap, orgId, userId);
}

/**
 * Room-level access, rechecked against CURRENT records on every list, open,
 * send and notification. Historical membership alone never suffices.
 */
export function canAccessRoom(snap: TeamAuthSnapshot, c: TeamConversation, userId: string): boolean {
  if (!c.memberUserIds.includes(userId)) return false;
  if (!canUseTeamChat(snap, c.orgId, userId)) return false;
  if (c.kind === "workplace") {
    if (isOrgMember(snap, c.orgId, userId)) return true;
    const emp = activeEmployeeAt(snap, c.orgId, userId);
    return !!emp && !!c.workplaceId && emp.workplaceIds.includes(c.workplaceId);
  }
  return true;
}

export function teamPeople(
  snap: TeamAuthSnapshot,
  orgId: string,
  userId: string,
): { userId: string; name: string; role: string }[] {
  const out = new Map<string, { userId: string; name: string; role: string }>();
  const actorIsMember = isOrgMember(snap, orgId, userId);
  const actorEmp = activeEmployeeAt(snap, orgId, userId);
  for (const e of snap.employees) {
    if (e.orgId !== orgId || !e.userId || e.status !== "active" || e.userId === userId) continue;
    const sharesWorkplace = !!actorEmp && e.workplaceIds.some((w) => actorEmp.workplaceIds.includes(w));
    if (!actorIsMember && !sharesWorkplace) continue;
    out.set(e.userId, { userId: e.userId, name: e.fullName, role: e.roleTitle });
  }
  for (const m of snap.members) {
    if (m.orgId !== orgId || m.userId === userId || out.has(m.userId)) continue;
    const u = snap.users.find((x) => x.id === m.userId);
    if (u) out.set(m.userId, { userId: m.userId, name: u.name, role: "Manager/team" });
  }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function visibleTeamConversations(
  snap: TeamAuthSnapshot,
  conversations: TeamConversation[],
  userId: string,
): TeamConversation[] {
  return conversations
    .filter((c) => canAccessRoom(snap, c, userId))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

/** Direct rooms are deduplicated by organisation + the sorted member pair. */
export function directRoomKey(orgId: string, a: string, b: string): string {
  return `${orgId}:${[a, b].sort().join("+")}`;
}

/** Default page size for team message history (newest slice first). */
export const TEAM_MESSAGE_PAGE = 50;
