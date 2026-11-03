"use server";

import { revalidatePath } from "next/cache";
import { candidateNotificationSection, type CandidateNotificationSection } from "@/lib/chat/candidate-notifications";
import { employerNotificationSection, type EmployerNotificationSection } from "@/lib/chat/employer-notifications";
import { messageNotificationMatchesConversation } from "@/lib/chat/message-notifications";
import { getSessionUser } from "@/server/auth/session";
import { commit, db } from "@/server/demo/store";

export type NotificationSectionFilter = CandidateNotificationSection | EmployerNotificationSection;

function matchesSection(n: { kind: string; href?: string; section?: string }, section: NotificationSectionFilter): boolean {
  if (section === "hiring" || section === "workplace") return employerNotificationSection(n) === section;
  return candidateNotificationSection(n) === section;
}

export async function markAllNotificationsRead(section?: NotificationSectionFilter) {
  const session = await getSessionUser();
  if (!session) throw new Error("Not signed in.");
  const now = new Date().toISOString();
  for (const n of db().notifications) {
    if (n.userId !== session.user.id || n.readAt) continue;
    if (section && !matchesSection(n, section)) continue;
    n.readAt = now;
  }
  commit();
  revalidatePath("/candidate", "layout");
  revalidatePath("/candidate/notifications");
  revalidatePath("/employer", "layout");
  revalidatePath("/employer/notifications");
}

export async function markNotificationRead(id: string) {
  const session = await getSessionUser();
  if (!session) throw new Error("Not signed in.");
  const n = db().notifications.find((x) => x.id === id && x.userId === session.user.id);
  if (n && !n.readAt) {
    n.readAt = new Date().toISOString();
    commit();
    revalidatePath("/candidate", "layout");
    revalidatePath("/candidate/notifications");
    revalidatePath("/employer", "layout");
    revalidatePath("/employer/notifications");
  }
}

/**
 * Clears unread message notifications for one conversation only.
 * `conversationScope` must be a conversation id (or unique href token) —
 * prefer hrefs with `conversationId=` or `/messages/:id`.
 */
export async function markMessageNotificationsRead(conversationScope: string) {
  const session = await getSessionUser();
  if (!session) return;
  const scope = conversationScope.trim();
  if (!scope) return;
  const now = new Date().toISOString();
  let changed = false;
  for (const n of db().notifications) {
    if (
      n.userId === session.user.id &&
      n.kind === "message" &&
      !n.readAt &&
      messageNotificationMatchesConversation(n.href, scope)
    ) {
      n.readAt = now;
      changed = true;
    }
  }
  if (changed) {
    commit();
    revalidatePath("/candidate", "layout");
    revalidatePath("/candidate/notifications");
    revalidatePath("/employer", "layout");
    revalidatePath("/employer/notifications");
  }
}
