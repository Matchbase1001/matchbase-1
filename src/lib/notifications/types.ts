import type { NotificationKind, NotificationSection } from "@/lib/domain/types";
import type { Permission } from "@/lib/access/permissions";

/**
 * Honest delivery lifecycle for durable notification outbox rows.
 * Never claim provider "delivered" without a confirming webhook/provider status.
 */
export type NotificationOutboxDelivery =
  | "pending"
  /** In-app notification row created (unread / action-required as authored). */
  | "in_app_created"
  /** Email channel requested but EMAIL_PROVIDER is none / unconfigured. */
  | "blocked_no_provider"
  /** Provider HTTP accept (queued by Resend/Postmark) — not end-user delivery. */
  | "provider_accepted"
  /** Transient provider / write failure; eligible for retry/backoff. */
  | "failed_retryable"
  /** Exhausted retries; needs operator attention. */
  | "dead_letter"
  /** Source request resolved; reminder / pending fan-out cancelled. */
  | "cancelled"
  /** Prefs / quiet hours suppressed email (in-app may still have been created). */
  | "suppressed_prefs";

export type NotificationChannel = "in_app" | "email";

export type NotificationOutboxEvent = {
  id: string;
  orgId?: string;
  /** Recipient user id (profiles / demo users). */
  userId: string;
  kind: NotificationKind;
  title: string;
  body: string;
  href?: string;
  section?: NotificationSection;
  actionRequired?: boolean;
  /** Clear action-required + cancel pending when source resolves. */
  sourceKey?: string;
  /** Unique per recipient+event — retries return the same outbox row. */
  idempotencyKey: string;
  channels: NotificationChannel[];
  delivery: NotificationOutboxDelivery;
  attempts: number;
  nextAttemptAt?: string;
  lastError?: string;
  /** Set when an in-app notifications row was created. */
  notificationId?: string;
  /** Provider message id when provider_accepted (never invented). */
  providerMessageId?: string;
  createdAt: string;
  updatedAt: string;
};

export type EmitNotificationInput = {
  userId: string;
  orgId?: string;
  kind: NotificationKind;
  title: string;
  body: string;
  href?: string;
  section?: NotificationSection;
  actionRequired?: boolean;
  sourceKey?: string;
  /** Required for durable dedupe. */
  idempotencyKey: string;
  /** Default: in_app only. Email is never claimed delivered without a provider. */
  channels?: NotificationChannel[];
};

export type EmitOrgMembersInput = {
  orgId: string;
  entry: Omit<EmitNotificationInput, "userId" | "orgId" | "idempotencyKey"> & {
    /** Base key; per-member suffix `:u:{userId}` is appended. */
    idempotencyKey: string;
  };
  exceptUserId?: string;
  requirePermission?: Permission;
  /** Body for members lacking requirePermission (amounts stripped, etc.). */
  redactedBody?: string;
};

export type RecordAuditInput = {
  orgId?: string;
  actorId: string | "system";
  action: string;
  targetType: string;
  targetId: string;
  detail?: string;
  /** Optional durable dedupe for retried side-effects. */
  idempotencyKey?: string;
};

export type ProcessOutboxResult = {
  claimed: number;
  processed: number;
  failed: number;
  skipped: number;
};
