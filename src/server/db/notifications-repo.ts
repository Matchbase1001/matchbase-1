import type { AuditLog, Notification } from "@/lib/domain/types";
import type { NotificationOutboxEvent, RecordAuditInput } from "@/lib/notifications/types";

export type EnqueueOutboxResult = {
  /** False when an existing row matched the idempotency key. */
  created: boolean;
  event: NotificationOutboxEvent;
};

/**
 * Durable notifications + audit persistence.
 * Demo and Supabase adapters share this surface; never fall back across modes.
 */
export interface NotificationsRepo {
  enqueueOutbox(event: NotificationOutboxEvent): Promise<EnqueueOutboxResult>;
  getOutboxByIdempotencyKey(key: string): Promise<NotificationOutboxEvent | null>;
  /** Claim due pending/failed_retryable rows (increments attempts). */
  claimDueOutbox(limit: number, asOf: Date): Promise<NotificationOutboxEvent[]>;
  updateOutbox(event: NotificationOutboxEvent): Promise<NotificationOutboxEvent>;
  /**
   * Insert in-app notification. When idempotencyKey is set, returns existing on conflict.
   * created=false means the row already existed (idempotent retry).
   */
  insertNotification(
    notification: Notification,
  ): Promise<{ created: boolean; notification: Notification }>;
  listNotificationsForUser(userId: string, limit?: number): Promise<Notification[]>;
  markNotificationRead(userId: string, id: string, readAt: string): Promise<boolean>;
  markAllNotificationsRead(
    userId: string,
    readAt: string,
    opts?: { section?: string; kind?: string },
  ): Promise<number>;
  /** Clear actionRequired + cancel pending outbox for sourceKey. Returns cleared notification count. */
  resolveSource(sourceKey: string): Promise<number>;
  insertAudit(entry: RecordAuditInput & { id?: string; at?: string }): Promise<AuditLog>;
}
