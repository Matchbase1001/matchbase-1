import "server-only";
import { revalidatePath } from "next/cache";
import type { AuditLog, Notification } from "@/lib/domain/types";
import { candidateNotificationSection } from "@/lib/chat/candidate-notifications";
import { employerNotificationSection } from "@/lib/chat/employer-notifications";
import { db } from "@/server/demo/store";
import { newId } from "@/server/util/ids";

export function audit(entry: Omit<AuditLog, "id" | "at">) {
  db().auditLogs.unshift({ ...entry, id: newId("aud"), at: new Date().toISOString() });
}

function resolveSection(entry: Omit<Notification, "id" | "createdAt">): Notification["section"] {
  if (entry.section) return entry.section;
  const href = entry.href ?? "";
  if (href.startsWith("/employer")) return employerNotificationSection(entry);
  return candidateNotificationSection(entry);
}

/**
 * In-app notifications only. Email delivery requires a configured provider
 * (EMAIL_PROVIDER); until then nothing is reported as "sent by email".
 * Revalidates shells so unread badges update after events.
 */
export function notify(entry: Omit<Notification, "id" | "createdAt" | "section"> & { section?: Notification["section"] }) {
  const section = resolveSection(entry);
  db().notifications.unshift({
    ...entry,
    section,
    id: newId("ntf"),
    createdAt: new Date().toISOString(),
  });
  try {
    revalidatePath("/candidate", "layout");
    revalidatePath("/candidate/notifications");
    revalidatePath("/employer", "layout");
    revalidatePath("/employer/notifications");
  } catch {
    /* seed / scripts */
  }
}

/** Notify every organisation member (optional exclude). Used for hiring/workplace alerts. */
export function notifyOrgMembers(
  orgId: string,
  entry: Omit<Parameters<typeof notify>[0], "userId">,
  opts?: { exceptUserId?: string },
) {
  for (const m of db().members.filter((x) => x.orgId === orgId)) {
    if (opts?.exceptUserId && m.userId === opts.exceptUserId) continue;
    notify({ ...entry, userId: m.userId });
  }
}
