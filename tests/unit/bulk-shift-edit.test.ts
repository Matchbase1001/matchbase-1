import { describe, expect, it } from "vitest";
import type { ShiftDemand } from "@/lib/domain/workforce";
import { applyBulkShiftEdit, previewBulkShiftEdit } from "@/lib/workforce/bulk-shift-edit";

const demand = (id: string, over: Partial<ShiftDemand> = {}): ShiftDemand =>
  ({
    id,
    orgId: "org_x",
    workplaceId: "wp_main",
    workplaceLabel: "Main",
    roleTitle: "Barista",
    requiredSkills: [],
    preferredSkills: [],
    requiredQualifications: [],
    startsAt: "2026-11-10T22:00:00.000Z",
    endsAt: "2026-11-11T06:00:00.000Z",
    timezone: "Australia/Sydney",
    requiredHeadcount: 1,
    breaks: [],
    status: "draft",
    revision: 1,
    createdBy: "usr_x",
    createdAt: "2026-11-01T00:00:00.000Z",
    updatedAt: "2026-11-01T00:00:00.000Z",
    ...over,
  }) as ShiftDemand;

describe("bulk shift edit", () => {
  it("previews per-item success and failure", () => {
    const shifts = [demand("a"), demand("b", { status: "published" }), demand("c", { status: "cancelled" })];
    const preview = previewBulkShiftEdit({
      shifts,
      shiftIds: ["a", "b", "c", "missing"],
      orgId: "org_x",
      op: { kind: "publish_drafts" },
    });
    expect(preview.wouldSucceed).toBe(1);
    expect(preview.wouldFail).toBe(3);
    expect(preview.items.find((i) => i.shiftId === "a")?.ok).toBe(true);
    expect(preview.items.find((i) => i.shiftId === "b")?.ok).toBe(false);
    expect(preview.items.find((i) => i.shiftId === "missing")?.error).toMatch(/not found/i);
  });

  it("atomic mode rolls back all mutations when any item fails", () => {
    const a = demand("a", { roleTitle: "Keep A", revision: 3 });
    const b = demand("b", { roleTitle: "Keep B", status: "cancelled", revision: 2 });
    const shifts = [a, b];

    const result = applyBulkShiftEdit({
      shifts,
      shiftIds: ["a", "b"],
      orgId: "org_x",
      op: { kind: "set_role", roleTitle: "New Role" },
      atomic: true,
      now: "2026-11-03T12:00:00.000Z",
    });

    expect(result.committed).toBe(false);
    expect(result.succeeded).toBe(0);
    expect(a.roleTitle).toBe("Keep A");
    expect(a.revision).toBe(3);
    expect(b.roleTitle).toBe("Keep B");
    expect(result.items.every((i) => !i.ok)).toBe(true);
    expect(result.items.find((i) => i.shiftId === "a")?.error).toMatch(/Rolled back/i);
  });

  it("non-atomic mode keeps successes when others fail", () => {
    const a = demand("a", { roleTitle: "Old A" });
    const b = demand("b", { status: "cancelled", roleTitle: "Old B" });
    const result = applyBulkShiftEdit({
      shifts: [a, b],
      shiftIds: ["a", "b"],
      orgId: "org_x",
      op: { kind: "set_role", roleTitle: "Team Lead" },
      atomic: false,
      now: "2026-11-03T12:00:00.000Z",
    });
    expect(result.committed).toBe(true);
    expect(result.succeeded).toBe(1);
    expect(result.failed).toBe(1);
    expect(a.roleTitle).toBe("Team Lead");
    expect(a.revision).toBe(2);
    expect(b.roleTitle).toBe("Old B");
  });

  it("publishes drafts in bulk", () => {
    const a = demand("a", { status: "draft" });
    const b = demand("b", { status: "draft" });
    const result = applyBulkShiftEdit({
      shifts: [a, b],
      shiftIds: ["a", "b"],
      orgId: "org_x",
      op: { kind: "publish_drafts" },
      atomic: true,
      now: "2026-11-03T12:00:00.000Z",
    });
    expect(result.committed).toBe(true);
    expect(a.status).toBe("published");
    expect(b.status).toBe("published");
  });
});
