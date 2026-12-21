"use client";

/**
 * Offline attendance queue (localStorage, versioned JSON).
 * Keyed by userId + employmentId so shared-device sessions stay scoped.
 * Clear via clearAttendanceQueueForUser on logout — never claim queued ops as server-saved.
 */

import { recordAttendanceEvent } from "@/server/actions/attendance";
import type { AttendanceEventKind } from "@/lib/domain/workforce";
import {
  commitEnqueued,
  commitSyncResult,
  enqueueOp,
  emptyQueue,
  markOpStatus,
  opsNeedingSync,
  parseQueue,
  pendingCount,
  pruneSynced,
  serializeQueue,
  queueKey,
  type AttendanceOfflineQueue,
  type QueuedAttendanceOp,
} from "@/lib/workforce/attendance-offline-queue";

function storage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function loadAttendanceQueue(userId: string, employmentId: string): AttendanceOfflineQueue {
  const raw = storage()?.getItem(queueKey(userId, employmentId)) ?? null;
  return parseQueue(raw, userId, employmentId);
}

export function saveAttendanceQueue(queue: AttendanceOfflineQueue): boolean {
  const s = storage();
  if (!s) return false;
  const pruned = pruneSynced(queue);
  const serialized = serializeQueue(pruned);
  try {
    s.setItem(queueKey(queue.userId, queue.employmentId), serialized);
    return s.getItem(queueKey(queue.userId, queue.employmentId)) === serialized;
  } catch {
    return false;
  }
}

/**
 * Shared-device logout hygiene: drop only server-confirmed (synced) ops.
 * Pending / syncing / failed / conflict ops stay keyed by userId so the next
 * person on the device cannot read them, and the owner can finish sync after
 * signing back in. Never claim queued work is server-saved.
 */
export function clearAttendanceQueueForUser(userId: string): void {
  const s = storage();
  if (!s) return;
  const prefix = `matchbase.attendance.v1.${userId}.`;
  const keys: string[] = [];
  for (let i = 0; i < s.length; i++) {
    const k = s.key(i);
    if (k?.startsWith(prefix)) keys.push(k);
  }
  for (const k of keys) {
    const raw = s.getItem(k);
    if (!raw) {
      s.removeItem(k);
      continue;
    }
    try {
      const parsed = JSON.parse(raw) as AttendanceOfflineQueue;
      if (!Array.isArray(parsed?.ops)) {
        s.removeItem(k);
        continue;
      }
      const keep = parsed.ops.filter((o) => o.status !== "synced");
      if (keep.length === 0) {
        s.removeItem(k);
        continue;
      }
      s.setItem(k, serializeQueue({ ...parsed, ops: keep }));
    } catch {
      // Corrupt entries are removed so they cannot leak across sessions.
      s.removeItem(k);
    }
  }
}

export function queueAttendanceOp(args: {
  userId: string;
  employmentId: string;
  kind: AttendanceEventKind;
  deviceAt?: string;
  assignmentId?: string;
  workplaceId?: string;
  breakPaid?: boolean;
  clientOpId?: string;
  location?: QueuedAttendanceOp["location"];
  locationError?: string;
}): { queue: AttendanceOfflineQueue; op: QueuedAttendanceOp | null; persisted: boolean } {
  const clientOpId = args.clientOpId ?? (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `local_${Date.now()}`);
  const previous = loadAttendanceQueue(args.userId, args.employmentId);
  const next = enqueueOp(previous, {
    clientOpId,
    kind: args.kind,
    deviceAt: args.deviceAt ?? new Date().toISOString(),
    employmentId: args.employmentId,
    assignmentId: args.assignmentId,
    workplaceId: args.workplaceId,
    breakPaid: args.breakPaid,
    location: args.location,
    locationError: args.locationError,
  });
  const saved = commitEnqueued(previous, next, saveAttendanceQueue(next));
  const op = saved.persisted ? (saved.queue.ops.find((item) => item.clientOpId === clientOpId) ?? null) : null;
  return { queue: saved.queue, op, persisted: saved.persisted };
}

export type SyncProgress = {
  queue: AttendanceOfflineQueue;
  synced: number;
  failed: number;
  authBlocked: boolean;
};

/**
 * Flush pending/failed ops. Marks synced only when ActionResult.ok.
 * On auth failure keeps the queue and surfaces “Sign in to sync”.
 */
export async function syncAttendanceQueue(userId: string, employmentId: string): Promise<SyncProgress> {
  let queue = loadAttendanceQueue(userId, employmentId);
  let synced = 0;
  let failed = 0;
  let authBlocked = false;
  const pending = opsNeedingSync(queue);

  for (const op of pending) {
    queue = loadAttendanceQueue(userId, employmentId);
    queue = markOpStatus(queue, op.clientOpId, "syncing");
    if (!saveAttendanceQueue(queue)) {
      failed++;
      continue;
    }

    let result: Awaited<ReturnType<typeof recordAttendanceEvent>>;
    try {
      result = await recordAttendanceEvent({
        clientOpId: op.clientOpId,
        kind: op.kind,
        deviceAt: op.deviceAt,
        employmentId: op.employmentId,
        assignmentId: op.assignmentId,
        workplaceId: op.workplaceId,
        breakPaid: op.breakPaid,
        location: op.location,
        locationError: op.locationError,
      });
    } catch {
      queue = commitSyncResult(loadAttendanceQueue(userId, employmentId), op.clientOpId, {
        ok: false,
        error: "Network error — will retry when online.",
      });
      saveAttendanceQueue(queue);
      failed++;
      continue;
    }

    if (result.ok) {
      queue = commitSyncResult(loadAttendanceQueue(userId, employmentId), op.clientOpId, { ok: true, eventId: result.data?.eventId });
      synced++;
    } else {
      const auth = /sign in/i.test(result.error);
      // Refusals that retrying cannot fix: wrong state, or the punch was made away from the venue.
      const conflict = /already clocked|requires an open|only while|clocking is only allowed|location is turned off|couldn't get your location/i.test(result.error);
      queue = commitSyncResult(loadAttendanceQueue(userId, employmentId), op.clientOpId, {
        ok: false,
        error: auth ? "Sign in to sync" : result.error,
        auth,
        conflict,
      });
      if (auth) authBlocked = true;
      failed++;
    }
    saveAttendanceQueue(queue);
  }

  queue = loadAttendanceQueue(userId, employmentId);
  return { queue, synced, failed, authBlocked };
}

export function attendancePendingBadgeCount(userId: string, employmentId: string): number {
  return pendingCount(loadAttendanceQueue(userId, employmentId));
}

export { emptyQueue, pendingCount };
