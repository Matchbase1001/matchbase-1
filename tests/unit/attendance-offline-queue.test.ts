import { describe, expect, it } from "vitest";
import {
  applySyncResult,
  emptyQueue,
  enqueueOp,
  hasAuthBlockedOps,
  markOpStatus,
  opsNeedingSync,
  parseQueue,
  pendingCount,
  pruneSynced,
  queueKey,
  recoverInterruptedOps,
  serializeQueue,
} from "@/lib/workforce/attendance-offline-queue";

describe("attendance offline queue", () => {
  it("keys storage by userId + employmentId", () => {
    expect(queueKey("u1", "e1")).toBe("matchbase.attendance.v1.u1.e1");
  });

  it("persists round-trip via serialize/parse", () => {
    let q = emptyQueue("u1", "emp1");
    q = enqueueOp(q, {
      clientOpId: "op-1",
      kind: "clock_in",
      deviceAt: "2026-11-03T09:00:00.000Z",
      employmentId: "emp1",
      queuedAt: "2026-11-03T09:00:00.000Z",
    });
    const raw = serializeQueue(q);
    const loaded = parseQueue(raw, "u1", "emp1");
    expect(loaded.ops).toHaveLength(1);
    expect(loaded.ops[0]!.status).toBe("pending");
    expect(loaded.ops[0]!.clientOpId).toBe("op-1");
  });

  it("rejects parse for wrong user or version (empty queue)", () => {
    const q = enqueueOp(emptyQueue("u1", "emp1"), {
      clientOpId: "op-1",
      kind: "clock_in",
      deviceAt: "2026-11-03T09:00:00.000Z",
      employmentId: "emp1",
    });
    expect(parseQueue(serializeQueue(q), "other", "emp1").ops).toHaveLength(0);
  });

  it("enqueues idempotently on clientOpId", () => {
    let q = emptyQueue("u1", "emp1");
    q = enqueueOp(q, {
      clientOpId: "same",
      kind: "clock_in",
      deviceAt: "2026-11-03T09:00:00.000Z",
      employmentId: "emp1",
    });
    q = enqueueOp(q, {
      clientOpId: "same",
      kind: "clock_in",
      deviceAt: "2026-11-03T09:00:01.000Z",
      employmentId: "emp1",
    });
    expect(q.ops).toHaveLength(1);
  });

  it("never marks synced unless ActionResult.ok", () => {
    let q = enqueueOp(emptyQueue("u1", "emp1"), {
      clientOpId: "op-1",
      kind: "clock_in",
      deviceAt: "2026-11-03T09:00:00.000Z",
      employmentId: "emp1",
    });
    q = markOpStatus(q, "op-1", "syncing");
    q = applySyncResult(q, "op-1", { ok: false, error: "Network error" });
    expect(q.ops[0]!.status).toBe("failed");
    expect(q.ops[0]!.serverEventId).toBeUndefined();

    q = applySyncResult(q, "op-1", { ok: true, eventId: "att_abc" });
    expect(q.ops[0]!.status).toBe("synced");
    expect(q.ops[0]!.serverEventId).toBe("att_abc");
  });

  it("keeps queue on auth failure and surfaces Sign in to sync", () => {
    let q = enqueueOp(emptyQueue("u1", "emp1"), {
      clientOpId: "op-1",
      kind: "clock_out",
      deviceAt: "2026-11-03T17:00:00.000Z",
      employmentId: "emp1",
    });
    q = applySyncResult(q, "op-1", { ok: false, error: "Sign in to sync", auth: true });
    expect(q.ops).toHaveLength(1);
    expect(q.ops[0]!.status).toBe("failed");
    expect(q.ops[0]!.lastError).toMatch(/sign in/i);
    expect(hasAuthBlockedOps(q)).toBe(true);
    expect(opsNeedingSync(q).map((o) => o.clientOpId)).toEqual(["op-1"]);
  });

  it("marks conflict without deleting the op", () => {
    let q = enqueueOp(emptyQueue("u1", "emp1"), {
      clientOpId: "op-1",
      kind: "clock_in",
      deviceAt: "2026-11-03T09:00:00.000Z",
      employmentId: "emp1",
    });
    q = applySyncResult(q, "op-1", {
      ok: false,
      error: "Already clocked in.",
      conflict: true,
    });
    expect(q.ops[0]!.status).toBe("conflict");
    expect(pendingCount(q)).toBe(0);
  });

  it("recovers syncing ops after reload so retry keeps the same clientOpId", () => {
    let q = enqueueOp(emptyQueue("u1", "emp1"), {
      clientOpId: "op-stuck",
      kind: "clock_in",
      deviceAt: "2026-11-03T09:00:00.000Z",
      employmentId: "emp1",
    });
    q = markOpStatus(q, "op-stuck", "syncing");
    expect(pendingCount(q)).toBe(1);

    const reloaded = parseQueue(serializeQueue(q), "u1", "emp1");
    expect(reloaded.ops[0]!.status).toBe("pending");
    expect(reloaded.ops[0]!.clientOpId).toBe("op-stuck");
    expect(opsNeedingSync(reloaded).map((o) => o.clientOpId)).toEqual(["op-stuck"]);

    const recovered = recoverInterruptedOps(q);
    expect(recovered.ops[0]!.status).toBe("pending");
  });

  it("includes syncing in opsNeedingSync so overlapping tabs cannot strand a punch", () => {
    let q = enqueueOp(emptyQueue("u1", "emp1"), {
      clientOpId: "op-1",
      kind: "clock_out",
      deviceAt: "2026-11-03T17:00:00.000Z",
      employmentId: "emp1",
    });
    q = markOpStatus(q, "op-1", "syncing");
    expect(opsNeedingSync(q).map((o) => o.clientOpId)).toEqual(["op-1"]);
  });

  it("prunes old synced ops only", () => {
    let q = emptyQueue("u1", "emp1");
    q = enqueueOp(q, {
      clientOpId: "old",
      kind: "clock_in",
      deviceAt: "2026-01-01T09:00:00.000Z",
      employmentId: "emp1",
      queuedAt: "2026-01-01T09:00:00.000Z",
    });
    q = applySyncResult(q, "old", { ok: true, eventId: "att_old" });
    q = enqueueOp(q, {
      clientOpId: "pending",
      kind: "clock_out",
      deviceAt: "2026-11-03T17:00:00.000Z",
      employmentId: "emp1",
      queuedAt: "2026-11-03T17:00:00.000Z",
    });
    const pruned = pruneSynced(q, Date.parse("2026-11-03T18:00:00.000Z"), 7 * 86_400_000);
    expect(pruned.ops.map((o) => o.clientOpId)).toEqual(["pending"]);
  });
});
