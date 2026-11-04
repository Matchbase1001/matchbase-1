import "server-only";
import type { AuditLog, Notification } from "@/lib/domain/types";
import type { NotificationOutboxEvent } from "@/lib/notifications/types";
import { commit, db } from "@/server/demo/store";
import { newId } from "@/server/util/ids";
import type { EnqueueOutboxResult, NotificationsRepo } from "./notifications-repo";

function outboxList(): NotificationOutboxEvent[] {
  const state = db();
  state.notificationOutbox ??= [];
  return state.notificationOutbox;
}

export function createDemoNotificationsRepo(): NotificationsRepo {
  return {
    async enqueueOutbox(event) {
      const list = outboxList();
      const existing = list.find((e) => e.idempotencyKey === event.idempotencyKey);
      if (existing) return { created: false, event: existing };
      list.unshift(event);
      commit();
      return { created: true, event };
    },

    async getOutboxByIdempotencyKey(key) {
      return outboxList().find((e) => e.idempotencyKey === key) ?? null;
    },

    async claimDueOutbox(limit, asOf) {
      const asOfIso = asOf.toISOString();
      const due = outboxList()
        .filter(
          (e) =>
            (e.delivery === "pending" || e.delivery === "failed_retryable") &&
            (e.nextAttemptAt ?? e.createdAt) <= asOfIso,
        )
        .sort((a, b) => (a.nextAttemptAt ?? a.createdAt).localeCompare(b.nextAttemptAt ?? b.createdAt))
        .slice(0, Math.max(1, Math.min(limit, 200)));
      const claimed: NotificationOutboxEvent[] = [];
      for (const e of due) {
        e.attempts += 1;
        e.updatedAt = new Date().toISOString();
        claimed.push(e);
      }
      if (claimed.length) commit();
      return claimed;
    },

    async updateOutbox(event) {
      const list = outboxList();
      const idx = list.findIndex((e) => e.id === event.id);
      if (idx >= 0) list[idx] = event;
      else list.unshift(event);
      commit();
      return event;
    },

    async insertNotification(notification) {
      const state = db();
      if (notification.idempotencyKey) {
        const existing = state.notifications.find((n) => n.idempotencyKey === notification.idempotencyKey);
        if (existing) return { created: false, notification: existing };
      }
      state.notifications.unshift(notification);
      commit();
      return { created: true, notification };
    },

    async listNotificationsForUser(userId, limit = 100) {
      return (db().notifications ?? [])
        .filter((n) => n.userId === userId)
        .slice(0, limit);
    },

    async markNotificationRead(userId, id, readAt) {
      const n = db().notifications.find((x) => x.id === id && x.userId === userId);
      if (!n || n.readAt) return false;
      n.readAt = readAt;
      commit();
      return true;
    },

    async markAllNotificationsRead(userId, readAt, opts) {
      let count = 0;
      for (const n of db().notifications) {
        if (n.userId !== userId || n.readAt) continue;
        if (opts?.kind && n.kind !== opts.kind) continue;
        if (opts?.section && n.section !== opts.section) continue;
        n.readAt = readAt;
        count++;
      }
      if (count) commit();
      return count;
    },

    async resolveSource(sourceKey) {
      let cleared = 0;
      for (const n of db().notifications) {
        if (n.sourceKey === sourceKey && n.actionRequired) {
          n.actionRequired = false;
          cleared++;
        }
      }
      for (const e of outboxList()) {
        if (
          e.sourceKey === sourceKey &&
          (e.delivery === "pending" || e.delivery === "failed_retryable")
        ) {
          e.delivery = "cancelled";
          e.updatedAt = new Date().toISOString();
          e.lastError = e.lastError ?? "source_resolved";
        }
      }
      if (cleared) commit();
      else commit();
      return cleared;
    },

    async insertAudit(entry) {
      const state = db();
      if (entry.idempotencyKey) {
        const existing = state.auditLogs.find(
          (a) => (a as AuditLog & { idempotencyKey?: string }).idempotencyKey === entry.idempotencyKey,
        );
        if (existing) return existing;
      }
      const row: AuditLog & { idempotencyKey?: string } = {
        id: entry.id ?? newId("aud"),
        orgId: entry.orgId,
        actorId: entry.actorId,
        action: entry.action,
        targetType: entry.targetType,
        targetId: entry.targetId,
        detail: entry.detail,
        at: entry.at ?? new Date().toISOString(),
        idempotencyKey: entry.idempotencyKey,
      };
      state.auditLogs.unshift(row);
      commit();
      return row;
    },
  };
}

export const demoNotificationsRepo = createDemoNotificationsRepo();
