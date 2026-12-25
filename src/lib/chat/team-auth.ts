import type { TeamConversation } from "@/lib/domain/workforce";

/**
 * Mode-agnostic snapshot for workplace team-chat authorisation.
 * Demo and Supabase adapters project into this shape; never trust
 * historical room membership alone.
 */
export type TeamAuthMember = { orgId: string; userId: string };
export type TeamAuthEmployee = {
  id?: string;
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
  // New starters (onboarding) are on the team too: they need the briefing chat before their first shift.
  return snap.employees.find((e) => e.orgId === orgId && e.userId === userId && (e.status === "active" || e.status === "onboarding"));
}

export function canUseTeamChat(snap: TeamAuthSnapshot, orgId: string, userId: string): boolean {
  return isOrgMember(snap, orgId, userId) || !!activeEmployeeAt(snap, orgId, userId);
}

/**
 * Room-level access, rechecked against CURRENT records on every list, open,
 * send and notification. Historical membership alone never suffices.
 * A member id may be a user id, or an employee id for someone who has no login yet.
 */
export function isConversationMember(snap: TeamAuthSnapshot, c: TeamConversation, userId: string): boolean {
  if (c.memberUserIds.includes(userId)) return true;
  return snap.employees.some(
    (e) => e.orgId === c.orgId && e.userId === userId && !!e.id && c.memberUserIds.includes(e.id),
  );
}

export function teamPersonName(snap: TeamAuthSnapshot, id: string): string {
  return (
    snap.users.find((u) => u.id === id)?.name ??
    snap.employees.find((e) => e.userId === id || e.id === id)?.fullName ??
    "Teammate"
  );
}

export function canAccessRoom(snap: TeamAuthSnapshot, c: TeamConversation, userId: string): boolean {
  if (!isConversationMember(snap, c, userId)) return false;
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
    if (e.orgId !== orgId || !e.userId || (e.status !== "active" && e.status !== "onboarding") || e.userId === userId) continue;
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

/**
 * Teammates the actor may message. People without a login are included by
 * employee id so a manager can open a chat; they see it after they sign in.
 */
export function messageableTeam(
  snap: TeamAuthSnapshot,
  orgId: string,
  userId: string,
): { id: string; name: string; role: string; hasLogin: boolean }[] {
  const out = new Map<string, { id: string; name: string; role: string; hasLogin: boolean }>();
  const actorIsMember = isOrgMember(snap, orgId, userId);
  const actorEmp = activeEmployeeAt(snap, orgId, userId);
  for (const e of snap.employees) {
    if (e.orgId !== orgId || (e.status !== "active" && e.status !== "onboarding") || e.userId === userId) continue;
    const sharesWorkplace = !!actorEmp && e.workplaceIds.some((w) => actorEmp.workplaceIds.includes(w));
    if (!actorIsMember && !sharesWorkplace) continue;
    const id = e.userId || e.id;
    if (!id) continue;
    out.set(id, { id, name: e.fullName, role: e.roleTitle, hasLogin: !!e.userId });
  }
  for (const m of snap.members) {
    if (m.orgId !== orgId || m.userId === userId || out.has(m.userId)) continue;
    const u = snap.users.find((x) => x.id === m.userId);
    if (u) out.set(m.userId, { id: m.userId, name: u.name, role: "Manager/team", hasLogin: true });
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

/**
 * Members for a new group: the actor plus teammates they are allowed to message.
 * Anyone outside that roster is rejected. A group needs at least two other people.
 */
export function groupRoster(
  actorId: string,
  allowedUserIds: string[],
  requestedUserIds: string[],
): { ok: true; memberUserIds: string[] } | { ok: false; error: string } {
  const allowed = new Set(allowedUserIds);
  const others: string[] = [];
  for (const id of requestedUserIds) {
    if (!id || id === actorId || others.includes(id)) continue;
    if (!allowed.has(id)) return { ok: false, error: "You can only add people on your team." };
    others.push(id);
  }
  if (others.length < 2) return { ok: false, error: "Choose at least two teammates for a group." };
  if (others.length > 49) return { ok: false, error: "A group can include up to 50 people." };
  return { ok: true, memberUserIds: [actorId, ...others] };
}

/** Direct rooms are deduplicated by organisation + the sorted member pair. */
export function directRoomKey(orgId: string, a: string, b: string): string {
  return `${orgId}:${[a, b].sort().join("+")}`;
}

/** Default page size for team message history (newest slice first). */
export const TEAM_MESSAGE_PAGE = 50;
