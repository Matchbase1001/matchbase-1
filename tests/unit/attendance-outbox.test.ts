import { describe, expect, it } from "vitest";
import { commitEnqueued, commitSyncResult, emptyQueue, enqueueOp } from "@/lib/workforce/attendance-offline-queue";
import { projectBreakPlanning } from "@/lib/workforce/break-planning-view";
import type { ClassificationChange, InstrumentConfirmation } from "@/lib/domain/workforce";

describe("attendance outbox", () => {
  it("does not keep an operation when the write fails", () => {
    const previous = emptyQueue("usr", "emp");
    const next = enqueueOp(previous, {
      clientOpId: "op_1",
      kind: "clock_in",
      deviceAt: "2026-11-09T00:00:00.000Z",
      employmentId: "emp",
    });
    const saved = commitEnqueued(previous, next, false);
    expect(saved.persisted).toBe(false);
    expect(saved.queue.ops).toEqual([]);
  });

  it("keeps a punch enqueued during an in-flight sync", () => {
    const base = emptyQueue("usr", "emp");
    const withFirst = enqueueOp(base, {
      clientOpId: "op_a",
      kind: "clock_in",
      deviceAt: "2026-11-09T00:00:00.000Z",
      employmentId: "emp",
    });
    const latest = enqueueOp(withFirst, {
      clientOpId: "op_b",
      kind: "break_start",
      deviceAt: "2026-11-09T04:00:00.000Z",
      employmentId: "emp",
      breakPaid: true,
    });
    const committed = commitSyncResult(latest, "op_a", { ok: true, eventId: "evt_1" });
    expect(committed.ops.find((op) => op.clientOpId === "op_a")?.status).toBe("synced");
    expect(committed.ops.find((op) => op.clientOpId === "op_b")?.status).toBe("pending");
  });
});

describe("break planning projection", () => {
  it("omits wage amounts and internal keys", () => {
    const confirmation: InstrumentConfirmation = {
      kind: "modern_award",
      awardCode: "MA000004",
      classificationId: "retail_level_1",
      employmentCategory: "part_time",
      shiftwork: false,
      effectiveFrom: "2026-01-01",
      reviewStatus: "confirmed",
      supportingNotes: "private note",
      confirmedBy: "usr_payroll",
    };
    const change: ClassificationChange = {
      id: "cls_1",
      idempotencyKey: "confirm:emp:2026-12-01:retail_level_1:fixed_agreed:5000::",
      effectiveFrom: "2026-12-01",
      classificationId: "retail_level_1",
      employmentCategory: "part_time",
      shiftwork: false,
      instrumentKind: "modern_award",
      awardCode: "MA000004",
      policy: { kind: "fixed_agreed", agreedHourlyCents: 5000 },
      reason: "Pay rise",
      status: "approved",
      createdAt: "2026-11-01T00:00:00.000Z",
      createdBy: "usr_payroll",
    };
    const view = projectBreakPlanning({ instrumentConfirmation: confirmation, classificationChanges: [change] });
    const encoded = JSON.stringify(view);
    expect(encoded).not.toContain("5000");
    expect(encoded).not.toContain("idempotency");
    expect(encoded).not.toContain("Pay rise");
    expect(encoded).not.toContain("usr_payroll");
    expect(encoded).not.toContain("private note");
    expect(view.arrangementChanges[0]?.awardCode).toBe("MA000004");
  });
});
