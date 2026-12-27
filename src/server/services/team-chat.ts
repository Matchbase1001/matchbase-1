import "server-only";
import type { TeamConversation } from "@/lib/domain/workforce";
import type { DemoState } from "@/server/demo/state";
import {
  TEAM_MESSAGE_PAGE,
  activeEmployeeAt as activeEmployeeAtSnap,
  canAccessRoom as canAccessRoomSnap,
  canUseTeamChat as canUseTeamChatSnap,
  directRoomKey,
  groupRoster,
  isOrgMember as isOrgMemberSnap,
  messageableTeam as messageableTeamSnap,
  teamPeople as teamPeopleSnap,
  visibleTeamConversations as visibleTeamConversationsSnap,
  type TeamAuthSnapshot,
} from "@/lib/chat/team-auth";
import { wf } from "./workforce";

export { TEAM_MESSAGE_PAGE, directRoomKey, groupRoster };
export type { TeamAuthSnapshot };

/**
 * Workplace team messaging authorisation. Access comes from ACTIVE EMPLOYMENT
 * in the organisation or from being an org member (manager) — never from a
 * candidate/application relationship. Ended employments lose access.
 */
export function authSnapshotFromDemo(state: DemoState): TeamAuthSnapshot {
  return {
    members: (state.members ?? []).map((m) => ({ orgId: m.orgId, userId: m.userId })),
    employees: (state.employees ?? []).map((e) => ({
      id: e.id,
      orgId: e.orgId,
      userId: e.userId,
      candidateId: e.candidateId,
      email: e.email,
      status: e.status,
      workplaceIds: e.workplaceIds,
      fullName: e.fullName,
      roleTitle: e.roleTitle,
    })),
    users: (state.users ?? []).map((u) => ({ id: u.id, name: u.name })),
  };
}

export function teamConversations(state: DemoState): TeamConversation[] {
  wf(state);
  state.teamConversations ??= [];
  return state.teamConversations;
}

export function isOrgMember(state: DemoState, orgId: string, userId: string): boolean {
  return isOrgMemberSnap(authSnapshotFromDemo(state), orgId, userId);
}

export function activeEmployeeAt(state: DemoState, orgId: string, userId: string) {
  return activeEmployeeAtSnap(authSnapshotFromDemo(state), orgId, userId);
}

export function canUseTeamChat(state: DemoState, orgId: string, userId: string): boolean {
  return canUseTeamChatSnap(authSnapshotFromDemo(state), orgId, userId);
}

export function canAccessRoom(state: DemoState, c: TeamConversation, userId: string): boolean {
  return canAccessRoomSnap(authSnapshotFromDemo(state), c, userId);
}

export function teamPeople(state: DemoState, orgId: string, userId: string): { userId: string; name: string; role: string }[] {
  return teamPeopleSnap(authSnapshotFromDemo(state), orgId, userId);
}

export function visibleTeamConversations(state: DemoState, userId: string): TeamConversation[] {
  return visibleTeamConversationsSnap(authSnapshotFromDemo(state), teamConversations(state), userId);
}

export function unreadTeamCount(c: TeamConversation, userId: string): number {
  const since = c.lastReadBy[userId] ?? "1970-01-01T00:00:00.000Z";
  return c.messages.filter((m) => m.at > since && m.senderUserId !== userId).length;
}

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

// Re-export pure helpers for supabase call sites.
export {
  canAccessRoomSnap as canAccessRoomOnSnapshot,
  canUseTeamChatSnap as canUseTeamChatOnSnapshot,
  messageableTeamSnap as messageableTeamOnSnapshot,
  teamPeopleSnap as teamPeopleOnSnapshot,
  visibleTeamConversationsSnap as visibleTeamConversationsOnSnapshot,
};
