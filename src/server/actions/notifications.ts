"use server";

import { revalidatePath } from "next/cache";
import { getSessionUser } from "@/server/auth/session";
import { commit, db } from "@/server/demo/store";

export async function markAllNotificationsRead() {
  const session = await getSessionUser();
  if (!session) throw new Error("Not signed in.");
  const now = new Date().toISOString();
  for (const n of db().notifications) if (n.userId === session.user.id && !n.readAt) n.readAt = now;
  commit();
  revalidatePath("/", "layout");
}

export async function markNotificationRead(id: string) {
  const session = await getSessionUser();
  if (!session) throw new Error("Not signed in.");
  const n = db().notifications.find((x) => x.id === id && x.userId === session.user.id);
  if (n && !n.readAt) {
    n.readAt = new Date().toISOString();
    commit();
  }
}

/** Clears unread chat badges for a conversation the current user just opened. */
export async function markMessageNotificationsRead(hrefContains: string) {
  const session = await getSessionUser();
  if (!session) return;
  const now = new Date().toISOString();
  let changed = false;
  for (const n of db().notifications) {
    if (n.userId === session.user.id && n.kind === "message" && !n.readAt && n.href?.includes(hrefContains)) {
      n.readAt = now;
      changed = true;
    }
  }
  if (changed) {
    commit();
    revalidatePath("/candidate", "layout");
    revalidatePath("/employer", "layout");
  }
}
