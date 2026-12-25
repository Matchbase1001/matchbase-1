import "server-only";
import { dataMode } from "@/server/db";
import { loadTeamAuthSnapshot } from "@/server/queries/messaging-auth";

/**
 * Someone added to a workplace after its chat room was made isn't a member yet,
 * so they can't see the room (e.g. when they open it from a notification). If
 * they belong to that workplace now, add them. Live only; demo rooms aren't
 * access-controlled this way.
 */
export async function joinWorkplaceRoomIfEligible(conversationId: string, userId: string): Promise<boolean> {
  if (dataMode() === "demo") return false;
  const { createSupabaseMessagingRepo } = await import("@/server/db/supabase-messaging-repo");
  const svc = createSupabaseMessagingRepo({ useServiceRole: true });
  const room = await svc.getTeamConversation(conversationId);
  if (room?.kind !== "workplace" || !room.workplaceId || room.memberUserIds.includes(userId)) return false;
  const s = await loadTeamAuthSnapshot(room.orgId);
  const belongs =
    s.members.some((m) => m.orgId === room.orgId && m.userId === userId) ||
    s.employees.some((e) => e.orgId === room.orgId && e.userId === userId && (e.status === "active" || e.status === "onboarding") && e.workplaceIds.includes(room.workplaceId!));
  if (!belongs) return false;
  await svc.updateTeamConversationMeta(room.id, { memberUserIds: [...room.memberUserIds, userId], updatedAt: new Date().toISOString() });
  return true;
}
