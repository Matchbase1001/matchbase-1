"use client";

/**
 * Offline attendance queue (localStorage, versioned JSON).
 * Keyed by userId + employmentId so shared-device sessions stay scoped.
 * Clear via clearAttendanceQueueForUser on logout — never claim queued ops as server-saved.
 */

import { recordAttendanceEvent } from "@/server/actions/attendance";
import type { AttendanceEventKind } from "@/lib/domain/workforce";
import {
  applySyncResult,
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

export function saveAttendanceQueue(queue: AttendanceOfflineQueue): void {
  const s = storage();
  if (!s) return;
  const pruned = pruneSynced(queue);
  s.setItem(queueKey(queue.userId, queue.employmentId), serializeQueue(pruned));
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
}): { queue: AttendanceOfflineQueue; op: QueuedAttendanceOp } {
  const clientOpId = args.clientOpId ?? (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `local_${Date.now()}`);
  let queue = loadAttendanceQueue(args.userId, args.employmentId);
  queue = enqueueOp(queue, {
    clientOpId,
    kind: args.kind,
    deviceAt: args.deviceAt ?? new Date().toISOString(),
    employmentId: args.employmentId,
    assignmentId: args.assignmentId,
    workplaceId: args.workplaceId,
    breakPaid: args.breakPaid,
  });
  saveAttendanceQueue(queue);
  const op = queue.ops.find((o) => o.clientOpId === clientOpId)!;
  return { queue, op };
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
    queue = markOpStatus(queue, op.clientOpId, "syncing");
    saveAttendanceQueue(queue);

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
      });
    } catch {
      queue = applySyncResult(queue, op.clientOpId, { ok: false, error: "Network error — will retry when online." });
      saveAttendanceQueue(queue);
      failed++;
      continue;
    }

    if (result.ok) {
      queue = applySyncResult(queue, op.clientOpId, { ok: true, eventId: result.data?.eventId });
      synced++;
    } else {
      const auth = /sign in/i.test(result.error);
      const conflict = /already clocked|requires an open|only while/i.test(result.error);
      queue = applySyncResult(queue, op.clientOpId, {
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
