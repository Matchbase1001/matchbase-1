import "server-only";
import type { AuditLog, Notification, NotificationKind, NotificationSection } from "@/lib/domain/types";
import type { NotificationChannel, NotificationOutboxDelivery, NotificationOutboxEvent } from "@/lib/notifications/types";
import { StorageError } from "./errors";
import type { EnqueueOutboxResult, NotificationsRepo } from "./notifications-repo";
import { serviceClient } from "@/server/supabase/clients";

function mapNotification(row: Record<string, unknown>): Notification {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    kind: row.kind as NotificationKind,
    title: String(row.title),
    body: String(row.body),
    href: row.href ? String(row.href) : undefined,
    section: row.section ? (row.section as NotificationSection) : undefined,
    actionRequired: Boolean(row.action_required),
    sourceKey: row.source_key ? String(row.source_key) : undefined,
    idempotencyKey: row.idempotency_key ? String(row.idempotency_key) : undefined,
    orgId: row.org_id ? String(row.org_id) : undefined,
    readAt: row.read_at ? String(row.read_at) : undefined,
    createdAt: String(row.created_at),
  };
}

function mapOutbox(row: Record<string, unknown>): NotificationOutboxEvent {
  const channels = Array.isArray(row.channels)
    ? (row.channels as string[]).filter((c): c is NotificationChannel => c === "in_app" || c === "email")
    : (["in_app"] as NotificationChannel[]);
  return {
    id: String(row.id),
    orgId: row.org_id ? String(row.org_id) : undefined,
    userId: String(row.user_id),
    kind: row.kind as NotificationKind,
    title: String(row.title),
    body: String(row.body),
    href: row.href ? String(row.href) : undefined,
    section: row.section ? (row.section as NotificationSection) : undefined,
    actionRequired: Boolean(row.action_required),
    sourceKey: row.source_key ? String(row.source_key) : undefined,
    idempotencyKey: String(row.idempotency_key),
    channels,
    delivery: row.delivery as NotificationOutboxDelivery,
    attempts: Number(row.attempts ?? 0),
    nextAttemptAt: row.next_attempt_at ? String(row.next_attempt_at) : undefined,
    lastError: row.last_error ? String(row.last_error) : undefined,
    notificationId: row.notification_id ? String(row.notification_id) : undefined,
    providerMessageId: row.provider_message_id ? String(row.provider_message_id) : undefined,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function outboxToRow(event: NotificationOutboxEvent): Record<string, unknown> {
  return {
    id: event.id,
    org_id: event.orgId ?? null,
    user_id: event.userId,
    kind: event.kind,
    title: event.title,
    body: event.body,
    href: event.href ?? null,
    section: event.section ?? null,
    action_required: Boolean(event.actionRequired),
    source_key: event.sourceKey ?? null,
    idempotency_key: event.idempotencyKey,
    channels: event.channels,
    delivery: event.delivery,
    attempts: event.attempts,
    next_attempt_at: event.nextAttemptAt ?? null,
    last_error: event.lastError ?? null,
    notification_id: event.notificationId ?? null,
    provider_message_id: event.providerMessageId ?? null,
    created_at: event.createdAt,
    updated_at: event.updatedAt,
  };
}

function notificationToRow(n: Notification): Record<string, unknown> {
  return {
    id: n.id,
    user_id: n.userId,
    kind: n.kind,
    title: n.title,
    body: n.body,
    href: n.href ?? null,
    section: n.section ?? null,
    action_required: Boolean(n.actionRequired),
    source_key: n.sourceKey ?? null,
    idempotency_key: n.idempotencyKey ?? null,
    org_id: n.orgId ?? null,
    read_at: n.readAt ?? null,
    created_at: n.createdAt,
  };
}

/**
 * Service-role writes: notifications/audit/outbox have no authenticated INSERT policies.
 * Callers must already have authorised the workplace action.
 */
export function createSupabaseNotificationsRepo(): NotificationsRepo {
  const sb = () => serviceClient();

  async function getByKey(key: string): Promise<NotificationOutboxEvent | null> {
    const { data, error } = await sb()
      .from("notification_outbox")
      .select("*")
      .eq("idempotency_key", key)
      .maybeSingle();
    if (error) {
      throw new StorageError(`Failed to load outbox event: ${error.message}`, "unavailable", {
        cause: error,
      });
    }
    return data ? mapOutbox(data as Record<string, unknown>) : null;
  }

  return {
    async enqueueOutbox(event) {
      const prior = await getByKey(event.idempotencyKey);
      if (prior) return { created: false, event: prior };

      const { data, error } = await sb()
        .from("notification_outbox")
        .insert(outboxToRow(event))
        .select("*")
        .maybeSingle();

      if (error) {
        // Race: another writer won — load existing.
        const existing = await getByKey(event.idempotencyKey);
        if (existing) return { created: false, event: existing };
        throw new StorageError(`Failed to enqueue notification: ${error.message}`, "unavailable", {
          cause: error,
        });
      }

      if (!data) {
        const existing = await getByKey(event.idempotencyKey);
        if (existing) return { created: false, event: existing };
        throw new StorageError("Failed to enqueue notification: empty response", "unavailable");
      }

      return { created: true, event: mapOutbox(data as Record<string, unknown>) } satisfies EnqueueOutboxResult;
    },

    async getOutboxByIdempotencyKey(key) {
      return getByKey(key);
    },

    async claimDueOutbox(limit, asOf) {
      const { data, error } = await sb().rpc("claim_notification_outbox", {
        p_limit: limit,
        p_as_of: asOf.toISOString(),
      });
      if (error) {
        throw new StorageError(`Failed to claim notification outbox: ${error.message}`, "unavailable", {
          cause: error,
        });
      }
      return (data ?? []).map((row: Record<string, unknown>) => mapOutbox(row));
    },

    async updateOutbox(event) {
      const { data, error } = await sb()
        .from("notification_outbox")
        .update(outboxToRow(event))
        .eq("id", event.id)
        .select("*")
        .maybeSingle();
      if (error) {
        throw new StorageError(`Failed to update outbox event: ${error.message}`, "unavailable", {
          cause: error,
        });
      }
      if (!data) {
        throw new StorageError("Outbox event not found after update", "unavailable");
      }
      return mapOutbox(data as Record<string, unknown>);
    },

    async insertNotification(notification) {
      if (notification.idempotencyKey) {
        const { data: existing } = await sb()
          .from("notifications")
          .select("*")
          .eq("idempotency_key", notification.idempotencyKey)
          .maybeSingle();
        if (existing) {
          return { created: false, notification: mapNotification(existing as Record<string, unknown>) };
        }
      }

      const { data, error } = await sb()
        .from("notifications")
        .insert(notificationToRow(notification))
        .select("*")
        .maybeSingle();

      if (error) {
        if (notification.idempotencyKey && /duplicate|unique/i.test(error.message)) {
          const { data: existing } = await sb()
            .from("notifications")
            .select("*")
            .eq("idempotency_key", notification.idempotencyKey)
            .maybeSingle();
          if (existing) {
            return { created: false, notification: mapNotification(existing as Record<string, unknown>) };
          }
        }
        throw new StorageError(`Failed to insert notification: ${error.message}`, "unavailable", {
          cause: error,
        });
      }
      if (!data) throw new StorageError("Failed to insert notification: empty response", "unavailable");
      return { created: true, notification: mapNotification(data as Record<string, unknown>) };
    },

    async listNotificationsForUser(userId, limit = 100) {
      // Own-row SELECT is allowed for authenticated; service role also works for workers.
      const { data, error } = await sb()
        .from("notifications")
        .select("*")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(limit);
      if (error) {
        throw new StorageError(`Failed to list notifications: ${error.message}`, "unavailable", {
          cause: error,
        });
      }
      return (data ?? []).map((row) => mapNotification(row as Record<string, unknown>));
    },

    async markNotificationRead(userId, id, readAt) {
      const { data, error } = await sb()
        .from("notifications")
        .update({ read_at: readAt })
        .eq("id", id)
        .eq("user_id", userId)
        .is("read_at", null)
        .select("id")
        .maybeSingle();
      if (error) {
        throw new StorageError(`Failed to mark notification read: ${error.message}`, "unavailable", {
          cause: error,
        });
      }
      return Boolean(data);
    },

    async markAllNotificationsRead(userId, readAt, opts) {
      let q = sb()
        .from("notifications")
        .update({ read_at: readAt })
        .eq("user_id", userId)
        .is("read_at", null);
      if (opts?.kind) q = q.eq("kind", opts.kind);
      if (opts?.section) q = q.eq("section", opts.section);
      const { data, error } = await q.select("id");
      if (error) {
        throw new StorageError(`Failed to mark notifications read: ${error.message}`, "unavailable", {
          cause: error,
        });
      }
      return (data ?? []).length;
    },

    async resolveSource(sourceKey) {
      const { data, error } = await sb().rpc("resolve_notification_source", {
        p_source_key: sourceKey,
      });
      if (error) {
        throw new StorageError(`Failed to resolve notification source: ${error.message}`, "unavailable", {
          cause: error,
        });
      }
      return Number(data ?? 0);
    },

    async insertAudit(entry) {
      if (entry.idempotencyKey) {
        const { data: existing } = await sb()
          .from("audit_logs")
          .select("*")
          .eq("idempotency_key", entry.idempotencyKey)
          .maybeSingle();
        if (existing) {
          return {
            id: String(existing.id),
            orgId: existing.org_id ? String(existing.org_id) : undefined,
            actorId: (existing.actor_id as string | null) ?? "system",
            action: String(existing.action),
            targetType: String(existing.target_type),
            targetId: String(existing.target_id),
            detail: existing.detail ? String(existing.detail) : undefined,
            at: String(existing.at),
          } satisfies AuditLog;
        }
      }

      const at = entry.at ?? new Date().toISOString();
      const { data, error } = await sb()
        .from("audit_logs")
        .insert({
          org_id: entry.orgId ?? null,
          actor_id: entry.actorId === "system" ? null : entry.actorId,
          action: entry.action,
          target_type: entry.targetType,
          target_id: entry.targetId,
          detail: entry.detail ?? null,
          at,
          idempotency_key: entry.idempotencyKey ?? null,
        })
        .select("*")
        .maybeSingle();

      if (error) {
        if (entry.idempotencyKey && /duplicate|unique/i.test(error.message)) {
          const { data: existing } = await sb()
            .from("audit_logs")
            .select("*")
            .eq("idempotency_key", entry.idempotencyKey)
            .maybeSingle();
          if (existing) {
            return {
              id: String(existing.id),
              orgId: existing.org_id ? String(existing.org_id) : undefined,
              actorId: (existing.actor_id as string | null) ?? "system",
              action: String(existing.action),
              targetType: String(existing.target_type),
              targetId: String(existing.target_id),
              detail: existing.detail ? String(existing.detail) : undefined,
              at: String(existing.at),
            };
          }
        }
        throw new StorageError(`Failed to insert audit log: ${error.message}`, "unavailable", {
          cause: error,
        });
      }
      if (!data) throw new StorageError("Failed to insert audit log: empty response", "unavailable");
      return {
        id: String(data.id),
        orgId: data.org_id ? String(data.org_id) : undefined,
        actorId: (data.actor_id as string | null) ?? "system",
        action: String(data.action),
        targetType: String(data.target_type),
        targetId: String(data.target_id),
        detail: data.detail ? String(data.detail) : undefined,
        at: String(data.at),
      };
    },
  };
}
