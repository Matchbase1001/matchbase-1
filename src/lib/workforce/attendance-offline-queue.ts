import type { AttendanceEventKind } from "@/lib/domain/workforce";

export const ATTENDANCE_QUEUE_VERSION = 1 as const;

export type OfflineOpStatus = "pending" | "syncing" | "synced" | "failed" | "conflict";

export type QueuedAttendanceOp = {
  clientOpId: string;
  kind: AttendanceEventKind;
  deviceAt: string;
  employmentId: string;
  assignmentId?: string;
  workplaceId?: string;
  breakPaid?: boolean;
  /** Phone position captured at the punch (checked against the clock-in area on sync). */
  location?: { latitude: number; longitude: number; accuracyM: number };
  locationError?: string;
  status: OfflineOpStatus;
  lastError?: string;
  queuedAt: string;
  /** Server event id once ActionResult.ok — never set from a local guess. */
  serverEventId?: string;
};

export type AttendanceOfflineQueue = {
  version: typeof ATTENDANCE_QUEUE_VERSION;
  userId: string;
  employmentId: string;
  ops: QueuedAttendanceOp[];
};

export type AttendanceSyncResult =
  | { ok: true; eventId?: string }
  | { ok: false; error: string; conflict?: boolean; auth?: boolean };

export function queueKey(userId: string, employmentId: string): string {
  return `matchbase.attendance.v${ATTENDANCE_QUEUE_VERSION}.${userId}.${employmentId}`;
}

export function emptyQueue(userId: string, employmentId: string): AttendanceOfflineQueue {
  return { version: ATTENDANCE_QUEUE_VERSION, userId, employmentId, ops: [] };
}

/**
 * Ops left in `syncing` after a reload/crash must retry with the same clientOpId.
 * Never drop them — server may or may not have accepted the punch.
 */
export function recoverInterruptedOps(queue: AttendanceOfflineQueue): AttendanceOfflineQueue {
  if (!queue.ops.some((o) => o.status === "syncing")) return queue;
  return {
    ...queue,
    ops: queue.ops.map((o) =>
      o.status === "syncing"
        ? { ...o, status: "pending" as const, lastError: o.lastError ?? "Interrupted before sync confirmed — retrying with same id." }
        : o,
    ),
  };
}

export function parseQueue(raw: string | null | undefined, userId: string, employmentId: string): AttendanceOfflineQueue {
  if (!raw) return emptyQueue(userId, employmentId);
  try {
    const parsed = JSON.parse(raw) as AttendanceOfflineQueue;
    if (parsed?.version !== ATTENDANCE_QUEUE_VERSION || parsed.userId !== userId || parsed.employmentId !== employmentId) {
      return emptyQueue(userId, employmentId);
    }
    if (!Array.isArray(parsed.ops)) return emptyQueue(userId, employmentId);
    return recoverInterruptedOps(parsed);
  } catch {
    return emptyQueue(userId, employmentId);
  }
}

export function serializeQueue(queue: AttendanceOfflineQueue): string {
  return JSON.stringify(queue);
}

/** Enqueue a new op as pending. Duplicate clientOpId is ignored (idempotent local). */
export function enqueueOp(
  queue: AttendanceOfflineQueue,
  op: Omit<QueuedAttendanceOp, "status" | "queuedAt"> & { queuedAt?: string },
): AttendanceOfflineQueue {
  if (queue.ops.some((o) => o.clientOpId === op.clientOpId)) return queue;
  const next: QueuedAttendanceOp = {
    ...op,
    status: "pending",
    queuedAt: op.queuedAt ?? new Date().toISOString(),
  };
  return { ...queue, ops: [...queue.ops, next] };
}

export function opsNeedingSync(queue: AttendanceOfflineQueue): QueuedAttendanceOp[] {
  // Include syncing so overlapping tabs / post-reload recovery still flush.
  return queue.ops.filter((o) => o.status === "pending" || o.status === "failed" || o.status === "syncing");
}

export function markOpStatus(
  queue: AttendanceOfflineQueue,
  clientOpId: string,
  status: OfflineOpStatus,
  extra?: { lastError?: string; serverEventId?: string },
): AttendanceOfflineQueue {
  return {
    ...queue,
    ops: queue.ops.map((o) => {
      if (o.clientOpId !== clientOpId) return o;
      return {
        ...o,
        status,
        lastError: extra?.lastError,
        serverEventId: extra?.serverEventId ?? o.serverEventId,
      };
    }),
  };
}

/**
 * Apply a server ActionResult. Never marks synced unless ok === true.
 * Auth failures leave the op pending/failed without dropping the queue.
 */
export function applySyncResult(
  queue: AttendanceOfflineQueue,
  clientOpId: string,
  result: AttendanceSyncResult,
): AttendanceOfflineQueue {
  if (result.ok) {
    return markOpStatus(queue, clientOpId, "synced", { serverEventId: result.eventId, lastError: undefined });
  }
  if (result.conflict) {
    return markOpStatus(queue, clientOpId, "conflict", { lastError: result.error });
  }
  if (result.auth) {
    // Keep for retry after sign-in — surface as failed with auth message.
    return markOpStatus(queue, clientOpId, "failed", { lastError: result.error || "Sign in to sync" });
  }
  return markOpStatus(queue, clientOpId, "failed", { lastError: result.error });
}

/**
 * Keep a newly enqueued operation only when the write succeeded.
 * A failed write returns the previous queue so the caller cannot claim it was stored.
 */
export function commitEnqueued(
  previous: AttendanceOfflineQueue,
  next: AttendanceOfflineQueue,
  writeOk: boolean,
): { queue: AttendanceOfflineQueue; persisted: boolean } {
  if (!writeOk) return { queue: previous, persisted: false };
  return { queue: next, persisted: true };
}

/**
 * Apply one sync result to the queue loaded after the request.
 * Operations enqueued while the request was in flight stay in `latest`.
 */
export function commitSyncResult(
  latest: AttendanceOfflineQueue,
  clientOpId: string,
  result: AttendanceSyncResult,
): AttendanceOfflineQueue {
  return applySyncResult(latest, clientOpId, result);
}

export function pendingCount(queue: AttendanceOfflineQueue): number {
  return queue.ops.filter((o) => o.status === "pending" || o.status === "syncing" || o.status === "failed").length;
}

export function hasAuthBlockedOps(queue: AttendanceOfflineQueue): boolean {
  return queue.ops.some((o) => o.status === "failed" && /sign in/i.test(o.lastError ?? ""));
}

/** Drop synced ops older than retainMs (default 7d) to keep localStorage small. */
export function pruneSynced(queue: AttendanceOfflineQueue, nowMs = Date.now(), retainMs = 7 * 86_400_000): AttendanceOfflineQueue {
  return {
    ...queue,
    ops: queue.ops.filter((o) => {
      if (o.status !== "synced") return true;
      const t = Date.parse(o.queuedAt);
      if (Number.isNaN(t)) return false;
      return nowMs - t < retainMs;
    }),
  };
}
