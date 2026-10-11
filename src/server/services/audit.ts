import "server-only";
import type { AuditLog, Notification } from "@/lib/domain/types";
import { db } from "@/server/demo/store";
import { newId } from "@/server/util/ids";

export function audit(entry: Omit<AuditLog, "id" | "at">) {
  db().auditLogs.unshift({ ...entry, id: newId("aud"), at: new Date().toISOString() });
}

/**
 * In-app notifications only. Email delivery requires a configured provider
 * (EMAIL_PROVIDER); until then nothing is reported as "sent by email".
 */
export function notify(entry: Omit<Notification, "id" | "createdAt">) {
  db().notifications.unshift({ ...entry, id: newId("ntf"), createdAt: new Date().toISOString() });
}
