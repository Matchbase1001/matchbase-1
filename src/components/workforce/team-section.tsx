import { buildThreadMessage, everyoneElseReadAt } from "@/lib/chat/message";
import { db } from "@/server/demo/store";
import { wf } from "@/server/services/workforce";
import { canUseTeamChat, teamPeople, unreadTeamCount, visibleTeamConversations } from "@/server/services/team-chat";
import { TeamChatPanel, type TeamConvoProp, type TeamPersonProp, type TeamWorkplaceProp } from "./team-chat-panel";

/** Server-built Team tab content for Messages (used from both employer and employee sides). */
export function TeamSection({ userId, orgId: onlyOrgId }: { userId: string; orgId?: string }) {
  const state = wf(db());
  const convos = visibleTeamConversations(state, userId).filter((c) => !onlyOrgId || c.orgId === onlyOrgId);
  const nameOf = (id: string) => state.users.find((u) => u.id === id)?.name ?? (state.employees ?? []).find((e) => e.userId === id)?.fullName ?? "Teammate";
  const conversations: TeamConvoProp[] = convos.map((c) => ({
    id: c.id, orgId: c.orgId, kind: c.kind,
    title: c.kind === "workplace" ? (c.title ?? "Workplace") : nameOf(c.memberUserIds.find((m) => m !== userId) ?? userId),
    unread: unreadTeamCount(c, userId),
    messages: c.messages.slice(-50).map((m) =>
      buildThreadMessage({
        message: m,
        all: c.messages,
        viewerId: userId,
        side: m.senderUserId === userId ? "right" : "left",
        senderName: nameOf(m.senderUserId),
        nameOf,
        conversationId: c.id,
        peerReadAt: everyoneElseReadAt(c.memberUserIds, c.lastReadBy, userId),
      }),
    ),
  }));
  const orgIds = new Set<string>();
  for (const e of state.employees ?? []) if (e.userId === userId && e.status === "active") orgIds.add(e.orgId);
  for (const m of state.members ?? []) if (m.userId === userId) orgIds.add(m.orgId);
  if (onlyOrgId) for (const id of [...orgIds]) if (id !== onlyOrgId) orgIds.delete(id);
  const people: TeamPersonProp[] = [];
  const workplaces: TeamWorkplaceProp[] = [];
  for (const orgId of orgIds) {
    if (!canUseTeamChat(state, orgId, userId)) continue;
    const orgName = state.organisations.find((o) => o.id === orgId)?.name ?? "Employer";
    for (const p of teamPeople(state, orgId, userId)) people.push({ orgId, orgName, ...p });
    const wpIds = new Set<string>();
    for (const e of state.employees ?? []) if (e.orgId === orgId && e.userId === userId && e.status === "active") e.workplaceIds.forEach((w) => wpIds.add(w));
    const org = state.organisations.find((o) => o.id === orgId);
    for (const w of org?.workplaces ?? []) if (wpIds.has(w.id) || (state.members ?? []).some((m) => m.orgId === orgId && m.userId === userId)) workplaces.push({ orgId, orgName, workplaceId: w.id, label: w.label });
  }
  return <TeamChatPanel conversations={conversations} people={people} workplaces={workplaces} />;
}
