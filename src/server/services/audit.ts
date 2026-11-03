import "server-only";
import { revalidatePath } from "next/cache";
import type { Permission } from "@/lib/access/permissions";
import { resolveAccess } from "@/lib/access/member-access";
import type { AuditLog, Notification } from "@/lib/domain/types";
import { candidateNotificationSection } from "@/lib/chat/candidate-notifications";
import { employerNotificationSection } from "@/lib/chat/employer-notifications";
import { redactSecretsFromText } from "@/lib/vault/redact";
import { db } from "@/server/demo/store";
import { newId } from "@/server/util/ids";

export function audit(entry: Omit<AuditLog, "id" | "at">) {
  const detail = entry.detail ? redactSecretsFromText(entry.detail) : entry.detail;
  db().auditLogs.unshift({ ...entry, detail, id: newId("aud"), at: new Date().toISOString() });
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
  // Vault guard: never persist TFN/account-shaped digit runs in notification bodies.
  const body = redactSecretsFromText(entry.body);
  db().notifications.unshift({
    ...entry,
    body,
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

export type NotifyOrgMembersOpts = {
  exceptUserId?: string;
  /**
   * When set, only members whose resolved permission set includes this key
   * receive `entry` as-is. Others are skipped unless `redactedBody` is provided.
   */
  requirePermission?: Permission;
  /** Body for members who lack `requirePermission` (e.g. payroll amounts stripped). */
  redactedBody?: string;
};

/** Notify organisation members (optional exclude / permission gate). Used for hiring/workplace alerts. */
export function notifyOrgMembers(
  orgId: string,
  entry: Omit<Parameters<typeof notify>[0], "userId">,
  opts?: NotifyOrgMembersOpts,
) {
  const state = db();
  for (const m of state.members.filter((x) => x.orgId === orgId)) {
    if (opts?.exceptUserId && m.userId === opts.exceptUserId) continue;
    if (opts?.requirePermission) {
      const access = resolveAccess(m, state.permissionSets);
      const allowed = access.permissions.includes(opts.requirePermission);
      if (!allowed) {
        if (opts.redactedBody === undefined) continue;
        notify({ ...entry, body: redactSecretsFromText(opts.redactedBody), userId: m.userId });
        continue;
      }
    }
    notify({ ...entry, userId: m.userId });
  }
}
