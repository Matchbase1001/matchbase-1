import { buildThreadMessage, everyoneElseReadAt, messagePreview } from "@/lib/chat/message";
import { dataMode, getTeamMessagingRepo, getWorkforceRepo } from "@/server/db";
import { db } from "@/server/demo/store";
import {
  canAccessRoomOnSnapshot,
  canUseTeamChatOnSnapshot,
  messageableTeamOnSnapshot,
  sliceTeamMessages,
  unreadTeamCount,
} from "@/server/services/team-chat";
import { teamPersonName } from "@/lib/chat/team-auth";
import { loadOrgName, loadOrgWorkplaces, loadTeamAuthSnapshot } from "@/server/queries/messaging-auth";
import { teamPhotoSrcByPerson } from "@/server/queries/team-avatar";
import { TeamChatPanel, type TeamConvoProp, type TeamPersonProp, type TeamWorkplaceProp } from "./team-chat-panel";

function groupFallbackTitle(memberUserIds: string[], userId: string, nameOf: (id: string) => string) {
  const names = memberUserIds.filter((id) => id !== userId).map(nameOf);
  if (names.length <= 3) return names.join(", ") || "Group";
  return `${names.slice(0, 2).join(", ")} and ${names.length - 2} others`;
}

/** Server-built Team tab content for Messages (used from both employer and employee sides). */
export async function TeamSection({
  userId,
  orgId: onlyOrgId,
  conversationId,
  employeeId,
  preferOpenUserId,
  layout = "embedded",
  workplaceId,
}: {
  userId: string;
  orgId?: string;
  conversationId?: string;
  /** Limit people and rooms to one Teams workspace. */
  workplaceId?: string;
  /** Open or highlight a DM with this employee's userId when possible. */
  employeeId?: string;
  /**
   * Prefer opening a DM with this user (manager or employee).
   * Takes precedence over employeeId lookup — used by record-linked enquiries.
   */
  preferOpenUserId?: string;
  /** Full-height messenger on the Messages page. Embedded keeps a card for other screens. */
  layout?: "page" | "embedded";
}) {
  const snap = await loadTeamAuthSnapshot(onlyOrgId);
  const repo = getTeamMessagingRepo();
  const visibleOrgIds = onlyOrgId
    ? [onlyOrgId]
    : [
        ...new Set([
          ...snap.employees.filter((employee) => employee.userId === userId && employee.status === "active").map((employee) => employee.orgId),
          ...snap.members.filter((member) => member.userId === userId).map((member) => member.orgId),
        ]),
      ];
  const allConvos = (await Promise.all(visibleOrgIds.map((orgId) => repo.listTeamConversations({ orgId })))).flat();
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

  const nameOf = (id: string) => teamPersonName(snap, id);
  const photos = await teamPhotoSrcByPerson(snap.employees);

  const conversations: TeamConvoProp[] = convos.map((c) => {
    const { page, hasEarlier } = sliceTeamMessages(c.messages);
    const peerId = c.memberUserIds.find((m) => m !== userId);
    const peer = snap.employees.find((e) => e.orgId === c.orgId && (e.userId === peerId || e.id === peerId));
    const last = c.messages[c.messages.length - 1];
    return {
      id: c.id,
      orgId: c.orgId,
      kind: c.kind,
      title:
        c.kind === "workplace"
          ? (c.title ?? "Workplace")
          : c.kind === "group"
            ? (c.title ?? groupFallbackTitle(c.memberUserIds, userId, nameOf))
            : nameOf(peerId ?? userId),
      subtitle:
        c.kind === "workplace"
          ? "Workplace room"
          : c.kind === "group"
            ? `Group · ${c.memberUserIds.length} people`
            : peer && !peer.userId
              ? "No login yet"
              : peer?.roleTitle || "Direct message",
      memberUserIds: c.memberUserIds,
      avatarUrl: c.kind === "direct" && peerId ? photos[peerId] : undefined,
      preview: messagePreview(last),
      previewOwn: last?.senderUserId === userId,
      updatedAt: c.updatedAt,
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
          memberIds: c.memberUserIds,
          lastReadBy: c.lastReadBy,
          avatarUrl: photos[m.senderUserId],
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
    const allowedUsers = new Set(
      snap.employees
        .filter((employee) => employee.orgId === orgId && employee.status === "active" && (!workplaceId || !employee.workplaceIds.length || employee.workplaceIds.includes(workplaceId)))
        .flatMap((employee) => [employee.userId, employee.id].filter(Boolean) as string[]),
    );
    for (const p of messageableTeamOnSnapshot(snap, orgId, userId)) {
      if (workplaceId && p.id !== userId && !allowedUsers.has(p.id)) continue;
      people.push({ orgId, orgName, userId: p.id, name: p.name, role: p.role, hasLogin: p.hasLogin, reachable: true, photoUrl: photos[p.id] });
    }
    const wpIds = new Set<string>();
    for (const e of snap.employees) {
      if (e.orgId === orgId && e.userId === userId && e.status === "active") e.workplaceIds.forEach((w) => wpIds.add(w));
    }
    const isMember = snap.members.some((m) => m.orgId === orgId && m.userId === userId);
    for (const w of await loadOrgWorkplaces(orgId)) {
      if (workplaceId && w.id !== workplaceId) continue;
      if (wpIds.has(w.id) || isMember) workplaces.push({ orgId, orgName, workplaceId: w.id, label: w.label });
    }
  }

  people.sort((a, b) => Number(a.reachable === false) - Number(b.reachable === false) || a.name.localeCompare(b.name));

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
      layout={layout}
    />
  );
}
