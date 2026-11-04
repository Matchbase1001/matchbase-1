"use server";

import { revalidatePath } from "next/cache";
import { candidateNotificationSection, type CandidateNotificationSection } from "@/lib/chat/candidate-notifications";
import { employerNotificationSection, type EmployerNotificationSection } from "@/lib/chat/employer-notifications";
import { messageNotificationMatchesConversation } from "@/lib/chat/message-notifications";
import { getSessionUser } from "@/server/auth/session";
import { dataMode, getNotificationsRepo } from "@/server/db";
import { commit, db } from "@/server/demo/store";

export type NotificationSectionFilter = CandidateNotificationSection | EmployerNotificationSection;

function matchesSection(n: { kind: string; href?: string; section?: string }, section: NotificationSectionFilter): boolean {
  if (section === "hiring" || section === "workplace") return employerNotificationSection(n) === section;
  return candidateNotificationSection(n) === section;
}

function revalidateInboxes() {
  revalidatePath("/candidate", "layout");
  revalidatePath("/candidate/notifications");
  revalidatePath("/employer", "layout");
  revalidatePath("/employer/notifications");
}

export async function markAllNotificationsRead(section?: NotificationSectionFilter) {
  const session = await getSessionUser();
  if (!session) throw new Error("Not signed in.");
  const now = new Date().toISOString();
  const repo = getNotificationsRepo();

  if (dataMode() === "supabase") {
    // Section filter requires client-side match when section is derived; load then mark.
    if (section) {
      const items = await repo.listNotificationsForUser(session.user.id, 200);
      for (const n of items) {
        if (n.readAt || !matchesSection(n, section)) continue;
        await repo.markNotificationRead(session.user.id, n.id, now);
      }
    } else {
      await repo.markAllNotificationsRead(session.user.id, now);
    }
    revalidateInboxes();
    return;
  }

  for (const n of db().notifications) {
    if (n.userId !== session.user.id || n.readAt) continue;
    if (section && !matchesSection(n, section)) continue;
    n.readAt = now;
  }
  commit();
  revalidateInboxes();
}

export async function markNotificationRead(id: string) {
  const session = await getSessionUser();
  if (!session) throw new Error("Not signed in.");
  const now = new Date().toISOString();
  const changed = await getNotificationsRepo().markNotificationRead(session.user.id, id, now);
  if (changed && dataMode() === "demo") {
    // demo repo already commits
  }
  if (changed) revalidateInboxes();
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
  const repo = getNotificationsRepo();
  const items = await repo.listNotificationsForUser(session.user.id, 200);
  let changed = false;
  for (const n of items) {
    if (
      n.kind === "message" &&
      !n.readAt &&
      messageNotificationMatchesConversation(n.href, scope)
    ) {
      await repo.markNotificationRead(session.user.id, n.id, now);
      changed = true;
    }
  }
  if (changed) revalidateInboxes();
}
