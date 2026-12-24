import "server-only";
import { revalidatePath } from "next/cache";
import type { Permission } from "@/lib/access/permissions";
import { resolveAccess } from "@/lib/access/member-access";
import type { Notification, OrgMember, PermissionSet } from "@/lib/domain/types";
import { candidateNotificationSection } from "@/lib/chat/candidate-notifications";
import { employerNotificationSection } from "@/lib/chat/employer-notifications";
import { recipientIdempotencyKey } from "@/lib/notifications/idempotency";
import type {
  EmitNotificationInput,
  EmitOrgMembersInput,
  NotificationOutboxEvent,
  ProcessOutboxResult,
  RecordAuditInput,
} from "@/lib/notifications/types";
import { redactSecretsFromText } from "@/lib/vault/redact";
import { env, integrations } from "@/config/env";
import { dataMode, getNotificationsRepo } from "@/server/db";
import { db } from "@/server/demo/store";
import { serviceClient } from "@/server/supabase/clients";
import { newId } from "@/server/util/ids";

const MAX_ATTEMPTS = 8;
const BASE_BACKOFF_MS = 30_000;

function resolveSection(
  entry: Pick<EmitNotificationInput, "section" | "kind" | "href">,
): Notification["section"] {
  if (entry.section) return entry.section;
  const href = entry.href ?? "";
  if (href.startsWith("/employer")) return employerNotificationSection(entry);
  return candidateNotificationSection(entry);
}

function revalidateNotificationShells() {
  try {
    revalidatePath("/candidate", "layout");
    revalidatePath("/candidate/notifications");
    revalidatePath("/employer", "layout");
    revalidatePath("/employer/notifications");
  } catch {
    /* seed / scripts / cron */
  }
}

function backoffMs(attempts: number): number {
  const exp = Math.min(Math.max(attempts, 1), 6);
  return BASE_BACKOFF_MS * 2 ** (exp - 1);
}

function buildOutboxEvent(input: EmitNotificationInput, at: string): NotificationOutboxEvent {
  return {
    id: newId("nout"),
    orgId: input.orgId,
    userId: input.userId,
    kind: input.kind,
    title: redactSecretsFromText(input.title),
    body: redactSecretsFromText(input.body),
    href: input.href,
    section: resolveSection(input),
    actionRequired: input.actionRequired,
    sourceKey: input.sourceKey,
    idempotencyKey: input.idempotencyKey,
    channels: input.channels?.length ? input.channels : ["in_app"],
    delivery: "pending",
    attempts: 0,
    createdAt: at,
    updatedAt: at,
  };
}

/**
 * Enqueue a durable notification and process it immediately when possible.
 * Idempotent on idempotencyKey — retries return the prior outbox row.
 * Never claims email delivered; provider_accepted only when EMAIL_PROVIDER accepts.
 */
export async function emitNotification(
  input: EmitNotificationInput,
): Promise<{ created: boolean; event: NotificationOutboxEvent; notification?: Notification }> {
  const repo = getNotificationsRepo();
  const at = new Date().toISOString();
  const draft = buildOutboxEvent(input, at);
  const { created, event } = await repo.enqueueOutbox(draft);

  // Already fully processed — do not re-create.
  if (
    !created &&
    (event.delivery === "in_app_created" ||
      event.delivery === "blocked_no_provider" ||
      event.delivery === "provider_accepted" ||
      event.delivery === "cancelled" ||
      event.delivery === "suppressed_prefs" ||
      event.delivery === "dead_letter")
  ) {
    return { created: false, event };
  }

  const processed = await processOneOutboxEvent(event);
  return {
    created,
    event: processed.event,
    notification: processed.notification,
  };
}

/** Permission-filtered org fan-out with per-member idempotency keys. */
export async function emitOrgMemberNotifications(input: EmitOrgMembersInput): Promise<number> {
  const members = await listOrgMembersForNotify(input.orgId);
  const sets = await listPermissionSetsForNotify(input.orgId);
  let count = 0;
  for (const m of members) {
    if (input.exceptUserId && m.userId === input.exceptUserId) continue;
    let body = input.entry.body;
    if (input.requirePermission) {
      const access = resolveAccess(m, sets);
      const allowed = access.permissions.includes(input.requirePermission);
      if (!allowed) {
        if (input.redactedBody === undefined) continue;
        body = input.redactedBody;
      }
    }
    await emitNotification({
      ...input.entry,
      orgId: input.orgId,
      userId: m.userId,
      body,
      idempotencyKey: recipientIdempotencyKey(input.entry.idempotencyKey, m.userId),
    });
    count++;
  }
  return count;
}

export async function recordAuditEvent(entry: RecordAuditInput) {
  const repo = getNotificationsRepo();
  const detail = entry.detail ? redactSecretsFromText(entry.detail) : entry.detail;
  return repo.insertAudit({ ...entry, detail });
}

/** Clear action-required + cancel pending reminders when a request resolves. */
export async function resolveNotificationSource(sourceKey: string): Promise<number> {
  if (!sourceKey.trim()) return 0;
  const cleared = await getNotificationsRepo().resolveSource(sourceKey);
  revalidateNotificationShells();
  return cleared;
}

export async function processDueNotificationOutbox(opts?: {
  limit?: number;
  asOf?: Date;
}): Promise<ProcessOutboxResult> {
  const repo = getNotificationsRepo();
  const asOf = opts?.asOf ?? new Date();
  const claimed = await repo.claimDueOutbox(opts?.limit ?? 50, asOf);
  let processed = 0;
  let failed = 0;
  let skipped = 0;
  for (const event of claimed) {
    if (event.delivery === "cancelled") {
      skipped++;
      continue;
    }
    try {
      await processOneOutboxEvent(event);
      processed++;
    } catch {
      failed++;
    }
  }
  return { claimed: claimed.length, processed, failed, skipped };
}

async function processOneOutboxEvent(
  event: NotificationOutboxEvent,
): Promise<{ event: NotificationOutboxEvent; notification?: Notification }> {
  const repo = getNotificationsRepo();
  const at = new Date().toISOString();

  if (event.delivery === "cancelled") {
    return { event };
  }

  let notification: Notification | undefined;
  const wantsInApp = event.channels.includes("in_app");
  const wantsEmail = event.channels.includes("email");

  try {
    if (wantsInApp && !event.notificationId) {
      const row: Notification = {
        id: newId("ntf"),
        userId: event.userId,
        kind: event.kind,
        title: event.title,
        body: event.body,
        href: event.href,
        section: event.section,
        actionRequired: event.actionRequired,
        sourceKey: event.sourceKey,
        idempotencyKey: event.idempotencyKey,
        orgId: event.orgId,
        createdAt: event.createdAt,
      };
      const inserted = await repo.insertNotification(row);
      notification = inserted.notification;
      event.notificationId = notification.id;
      // Also to their phone, once, when the notification is new.
      if (inserted.created) {
        const { pushToUser } = await import("./push");
        const msg = { title: event.title, body: event.body, href: event.href };
        // Send after the response so fan-outs to hundreds of staff don't wait on the push service.
        try {
          const { after } = await import("next/server");
          after(() => pushToUser(event.userId, msg));
        } catch {
          await pushToUser(event.userId, msg);
        }
      }
    }

    if (wantsEmail) {
      if (!integrations.email || env.EMAIL_PROVIDER === "none") {
        event.delivery = event.notificationId ? "in_app_created" : "blocked_no_provider";
        // Honest: in-app exists; email channel blocked — never claim emailed.
        if (event.notificationId) event.delivery = "in_app_created";
        else event.delivery = "blocked_no_provider";
        event.lastError = "EMAIL_PROVIDER not configured";
      } else {
        // No live mailer wired here — refuse to fabricate provider acceptance.
        event.delivery = event.notificationId ? "in_app_created" : "blocked_no_provider";
        event.lastError =
          "Email provider credentials present but outbound adapter is not wired; in-app only.";
      }
    } else {
      event.delivery = "in_app_created";
      event.lastError = undefined;
    }

    event.updatedAt = at;
    // Keep lastError when email was requested but blocked — in_app_created is not email success.
    const saved = await repo.updateOutbox(event);
    revalidateNotificationShells();
    return { event: saved, notification };
  } catch (err) {
    const message = err instanceof Error ? err.message : "unknown error";
    event.lastError = message;
    event.updatedAt = at;
    if (event.attempts >= MAX_ATTEMPTS) {
      event.delivery = "dead_letter";
    } else {
      event.delivery = "failed_retryable";
      event.nextAttemptAt = new Date(Date.now() + backoffMs(event.attempts)).toISOString();
    }
    const saved = await repo.updateOutbox(event);
    throw Object.assign(err instanceof Error ? err : new Error(message), { outbox: saved });
  }
}

async function listOrgMembersForNotify(orgId: string): Promise<OrgMember[]> {
  if (dataMode() === "demo") {
    return db().members.filter((m) => m.orgId === orgId);
  }
  const { data, error } = await serviceClient()
    .from("org_members")
    .select("id, org_id, user_id, role, title, assigned_job_ids, permission_set_id, joined_at")
    .eq("org_id", orgId);
  if (error) {
    throw new Error(`Failed to list org members for notify: ${error.message}`);
  }
  return (data ?? []).map((row) => ({
    id: String(row.id),
    orgId: String(row.org_id),
    userId: String(row.user_id),
    role: row.role,
    title: String(row.title ?? ""),
    assignedJobIds: Array.isArray(row.assigned_job_ids) ? row.assigned_job_ids.map(String) : [],
    permissionSetId: row.permission_set_id ? String(row.permission_set_id) : undefined,
    joinedAt: String(row.joined_at ?? new Date(0).toISOString()),
  })) as OrgMember[];
}

async function listPermissionSetsForNotify(orgId: string): Promise<PermissionSet[]> {
  if (dataMode() === "demo") {
    return (db().permissionSets ?? []).filter((s) => s.orgId === orgId);
  }
  const { data, error } = await serviceClient().from("permission_sets").select("*").eq("org_id", orgId);
  if (error) {
    throw new Error(`Failed to list permission sets for notify: ${error.message}`);
  }
  return (data ?? []).map((row) => ({
    id: String(row.id),
    orgId: String(row.org_id),
    name: String(row.name ?? ""),
    description: String(row.description ?? ""),
    level: row.level ?? "standard",
    permissions: Array.isArray(row.permissions) ? row.permissions.map(String) : [],
    assignedJobsOnly: Boolean(row.assigned_jobs_only),
    builtIn: row.built_in,
    createdAt: String(row.created_at ?? new Date(0).toISOString()),
    defaultsVersion: row.defaults_version ?? undefined,
  })) as PermissionSet[];
}

/** Test helper: map requirePermission gate without I/O. */
export function memberPassesNotifyPermission(
  member: OrgMember,
  sets: PermissionSet[],
  requirePermission?: Permission,
): boolean {
  if (!requirePermission) return true;
  return resolveAccess(member, sets).permissions.includes(requirePermission);
}
