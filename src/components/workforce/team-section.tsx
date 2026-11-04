import { buildThreadMessage, everyoneElseReadAt } from "@/lib/chat/message";
import { dataMode, getMessagingRepo, getWorkforceRepo } from "@/server/db";
import { db } from "@/server/demo/store";
import {
  canAccessRoomOnSnapshot,
  canUseTeamChatOnSnapshot,
  sliceTeamMessages,
  teamPeopleOnSnapshot,
  unreadTeamCount,
} from "@/server/services/team-chat";
import { loadOrgName, loadOrgWorkplaces, loadTeamAuthSnapshot } from "@/server/queries/messaging-auth";
import { TeamChatPanel, type TeamConvoProp, type TeamPersonProp, type TeamWorkplaceProp } from "./team-chat-panel";

/** Server-built Team tab content for Messages (used from both employer and employee sides). */
export async function TeamSection({
  userId,
  orgId: onlyOrgId,
  conversationId,
  employeeId,
  preferOpenUserId,
}: {
  userId: string;
  orgId?: string;
  conversationId?: string;
  /** Open or highlight a DM with this employee's userId when possible. */
  employeeId?: string;
  /**
   * Prefer opening a DM with this user (manager or employee).
   * Takes precedence over employeeId lookup — used by record-linked enquiries.
   */
  preferOpenUserId?: string;
}) {
  const snap = await loadTeamAuthSnapshot(onlyOrgId);
  const repo = getMessagingRepo();
  const allConvos = onlyOrgId
    ? await repo.listTeamConversations({ orgId: onlyOrgId })
    : await repo.listTeamConversations();
  const convos = allConvos
    .filter((c) => canAccessRoomOnSnapshot(snap, c, userId))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  let preferPeerUserId = preferOpenUserId;
  if (!preferPeerUserId && employeeId) {
    if (dataMode() === "demo") {
      preferPeerUserId = db().employees?.find((e) => e.id === employeeId)?.userId;
    } else if (onlyOrgId) {
      preferPeerUserId = (await getWorkforceRepo().getEmployee(onlyOrgId, employeeId))?.userId;
    }
  }

  const nameOf = (id: string) =>
    snap.users.find((u) => u.id === id)?.name ?? snap.employees.find((e) => e.userId === id)?.fullName ?? "Teammate";

  const conversations: TeamConvoProp[] = convos.map((c) => {
    const { page, hasEarlier } = sliceTeamMessages(c.messages);
    return {
      id: c.id,
      orgId: c.orgId,
      kind: c.kind,
      title: c.kind === "workplace" ? (c.title ?? "Workplace") : nameOf(c.memberUserIds.find((m) => m !== userId) ?? userId),
      unread: unreadTeamCount(c, userId),
      hasEarlier,
      messages: page.map((m) =>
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
    };
  });

  const orgIds = new Set<string>();
  for (const e of snap.employees) if (e.userId === userId && e.status === "active") orgIds.add(e.orgId);
  for (const m of snap.members) if (m.userId === userId) orgIds.add(m.orgId);
  if (onlyOrgId) for (const id of [...orgIds]) if (id !== onlyOrgId) orgIds.delete(id);

  const people: TeamPersonProp[] = [];
  const workplaces: TeamWorkplaceProp[] = [];
  for (const orgId of orgIds) {
    if (!canUseTeamChatOnSnapshot(snap, orgId, userId)) continue;
    const orgName = await loadOrgName(orgId);
    for (const p of teamPeopleOnSnapshot(snap, orgId, userId)) people.push({ orgId, orgName, ...p });
    const wpIds = new Set<string>();
    for (const e of snap.employees) {
      if (e.orgId === orgId && e.userId === userId && e.status === "active") e.workplaceIds.forEach((w) => wpIds.add(w));
    }
    const isMember = snap.members.some((m) => m.orgId === orgId && m.userId === userId);
    for (const w of await loadOrgWorkplaces(orgId)) {
      if (wpIds.has(w.id) || isMember) workplaces.push({ orgId, orgName, workplaceId: w.id, label: w.label });
    }
  }

  let defaultOpen = conversationId;
  if (!defaultOpen && preferPeerUserId) {
    const existing = conversations.find(
      (c) => c.kind === "direct" && convos.find((raw) => raw.id === c.id)?.memberUserIds.includes(preferPeerUserId),
    );
    defaultOpen = existing?.id;
  }

  return (
    <TeamChatPanel
      conversations={conversations}
      people={people}
      workplaces={workplaces}
      defaultOpen={defaultOpen}
      preferOpenUserId={preferPeerUserId}
      currentUserId={userId}
    />
  );
}
