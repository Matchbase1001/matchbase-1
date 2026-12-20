import "server-only";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import type { Permission } from "@/lib/access/permissions";
import { resolveAccess } from "@/lib/access/member-access";
import type { AuditLog, Notification } from "@/lib/domain/types";
import { candidateNotificationSection } from "@/lib/chat/candidate-notifications";
import { employerNotificationSection } from "@/lib/chat/employer-notifications";
import { redactSecretsFromText } from "@/lib/vault/redact";
import { dataMode } from "@/server/db";
import { db } from "@/server/demo/store";
import { newId } from "@/server/util/ids";
import { emitNotification, emitOrgMemberNotifications, recordAuditEvent } from "@/server/services/notifications";

/**
 * Records an audit event. In Supabase mode the row is written to `audit_logs`
 * after the response is sent, so older call sites that do not await still
 * leave a durable trail instead of failing the whole action. New code should
 * `await recordAuditEvent()` directly.
 */
export function audit(entry: Omit<AuditLog, "id" | "at">) {
  if (dataMode() === "supabase") {
    const write = () =>
      recordAuditEvent(entry).catch((err) => {
        console.error("[audit] Could not record audit event", entry.action, err);
      });
    try {
      after(write);
    } catch {
      // Outside a request (scripts, tests): write immediately.
      void write();
    }
    return;
  }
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
 * Demo in-app notifications only.
 * Under APP_DATA_MODE=supabase use `emitNotification` / `emitOrgMemberNotifications`
 * (durable outbox). Email delivery requires EMAIL_PROVIDER — never claimed sent here.
 */
export function notify(entry: Omit<Notification, "id" | "createdAt" | "section"> & { section?: Notification["section"] }) {
  if (dataMode() === "supabase") {
    const write = () =>
      emitNotification({
        userId: entry.userId,
        orgId: entry.orgId,
        kind: entry.kind,
        title: entry.title,
        body: entry.body,
        href: entry.href,
        section: entry.section,
        actionRequired: entry.actionRequired,
        sourceKey: entry.sourceKey,
        idempotencyKey: newId("ntf"),
      }).catch((err) => {
        console.error("[notify] Could not record notification", entry.kind, err);
      });
    try {
      after(write);
    } catch {
      void write();
    }
    return;
  }
  const section = resolveSection(entry);
  // Vault guard: never persist TFN/account-shaped digit runs in notification bodies.
  const body = redactSecretsFromText(entry.body);
  const title = redactSecretsFromText(entry.title);
  db().notifications.unshift({
    ...entry,
    title,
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

/** Demo org fan-out. Under supabase use `emitOrgMemberNotifications`. */
export function notifyOrgMembers(orgId: string, entry: Omit<Parameters<typeof notify>[0], "userId">, opts?: NotifyOrgMembersOpts) {
  if (dataMode() === "supabase") {
    const write = () =>
      emitOrgMemberNotifications({
        orgId,
        exceptUserId: opts?.exceptUserId,
        requirePermission: opts?.requirePermission,
        redactedBody: opts?.redactedBody,
        entry: {
          kind: entry.kind,
          title: entry.title,
          body: entry.body,
          href: entry.href,
          section: entry.section,
          actionRequired: entry.actionRequired,
          sourceKey: entry.sourceKey,
          idempotencyKey: newId("ntf"),
        },
      }).catch((err) => {
        console.error("[notify] Could not record organisation notifications", entry.kind, err);
      });
    try {
      after(write);
    } catch {
      void write();
    }
    return;
  }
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

export { emitNotification, emitOrgMemberNotifications, recordAuditEvent, resolveNotificationSource, processDueNotificationOutbox } from "./notifications";
