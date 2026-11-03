import type { ShiftDemand, ShiftStatus } from "@/lib/domain/workforce";
import { zonedParts, zonedTimeToUtc } from "@/lib/workforce/intervals";

export type BulkShiftEditOp =
  | { kind: "set_times"; date?: string; startMinutes: number; endMinutes: number; endsNextDay?: boolean }
  | { kind: "set_role"; roleTitle: string }
  | { kind: "cancel" }
  | { kind: "publish_drafts" };

export type BulkShiftEditItemResult = {
  shiftId: string;
  ok: boolean;
  error?: string;
  previousStatus?: ShiftStatus;
  nextStatus?: ShiftStatus;
};

export type BulkShiftEditPreview = {
  op: BulkShiftEditOp;
  shiftIds: string[];
  items: BulkShiftEditItemResult[];
  wouldSucceed: number;
  wouldFail: number;
};

export type BulkShiftEditApplyResult = {
  atomic: boolean;
  committed: boolean;
  items: BulkShiftEditItemResult[];
  succeeded: number;
  failed: number;
};

function cloneShift(s: ShiftDemand): ShiftDemand {
  return {
    ...s,
    requiredSkills: [...s.requiredSkills],
    preferredSkills: [...s.preferredSkills],
    requiredQualifications: [...s.requiredQualifications],
    breaks: s.breaks.map((b) => ({ ...b })),
  };
}

function validateOpAgainst(shift: ShiftDemand, op: BulkShiftEditOp): string | null {
  if (shift.status === "cancelled" && op.kind !== "publish_drafts") {
    return "Cancelled shifts can't be edited.";
  }
  if (op.kind === "publish_drafts" && shift.status !== "draft") {
    return "Only draft shifts can be published in bulk.";
  }
  if (op.kind === "cancel" && shift.status === "cancelled") {
    return "Already cancelled.";
  }
  if (op.kind === "set_role" && !op.roleTitle.trim()) {
    return "Role title is required.";
  }
  if (op.kind === "set_times") {
    if (op.endMinutes === op.startMinutes && !op.endsNextDay) return "Shift end must be after start.";
  }
  return null;
}

function applyOpToShift(shift: ShiftDemand, op: BulkShiftEditOp, now: string): void {
  if (op.kind === "set_role") {
    shift.roleTitle = op.roleTitle.trim();
  } else if (op.kind === "cancel") {
    shift.status = "cancelled";
  } else if (op.kind === "publish_drafts") {
    shift.status = "published";
  } else if (op.kind === "set_times") {
    const tz = shift.timezone || "Australia/Sydney";
    const startZ = zonedParts(shift.startsAt, tz);
    const date = op.date || startZ.date;
    const endDate = op.endsNextDay ? (() => {
      const [y, m, d] = date.split("-").map(Number);
      return new Date(Date.UTC(y!, m! - 1, d! + 1)).toISOString().slice(0, 10);
    })() : date;
    const startsAt = zonedTimeToUtc(date, op.startMinutes, tz).toISOString();
    const endsAt = zonedTimeToUtc(endDate, op.endMinutes, tz).toISOString();
    if (new Date(endsAt) <= new Date(startsAt)) {
      throw new Error("Shift end must be after start.");
    }
    shift.startsAt = startsAt;
    shift.endsAt = endsAt;
  }
  shift.revision++;
  shift.updatedAt = now;
}

export function previewBulkShiftEdit(input: {
  shifts: ShiftDemand[];
  shiftIds: string[];
  orgId: string;
  op: BulkShiftEditOp;
}): BulkShiftEditPreview {
  const byId = new Map(input.shifts.filter((s) => s.orgId === input.orgId).map((s) => [s.id, s]));
  const items: BulkShiftEditItemResult[] = [];
  for (const id of input.shiftIds) {
    const shift = byId.get(id);
    if (!shift) {
      items.push({ shiftId: id, ok: false, error: "Shift not found." });
      continue;
    }
    const err = validateOpAgainst(shift, input.op);
    if (err) {
      items.push({ shiftId: id, ok: false, error: err, previousStatus: shift.status });
      continue;
    }
    items.push({
      shiftId: id,
      ok: true,
      previousStatus: shift.status,
      nextStatus:
        input.op.kind === "cancel" ? "cancelled" : input.op.kind === "publish_drafts" ? "published" : shift.status,
    });
  }
  return {
    op: input.op,
    shiftIds: [...input.shiftIds],
    items,
    wouldSucceed: items.filter((i) => i.ok).length,
    wouldFail: items.filter((i) => !i.ok).length,
  };
}

/**
 * Apply bulk edits. When `atomic` is true, any per-item failure rolls all mutations back
 * (all-or-nothing). When false, successes commit and failures are reported per item.
 */
export function applyBulkShiftEdit(input: {
  shifts: ShiftDemand[];
  shiftIds: string[];
  orgId: string;
  op: BulkShiftEditOp;
  atomic: boolean;
  now: string;
}): BulkShiftEditApplyResult {
  const orgShifts = input.shifts.filter((s) => s.orgId === input.orgId);
  const byId = new Map(orgShifts.map((s) => [s.id, s]));
  const snapshots = new Map<string, ShiftDemand>();
  const items: BulkShiftEditItemResult[] = [];

  const restore = () => {
    for (const [id, snap] of snapshots) {
      const live = byId.get(id);
      if (!live) continue;
      Object.assign(live, snap);
      live.requiredSkills = [...snap.requiredSkills];
      live.preferredSkills = [...snap.preferredSkills];
      live.requiredQualifications = [...snap.requiredQualifications];
      live.breaks = snap.breaks.map((b) => ({ ...b }));
    }
  };

  for (const id of input.shiftIds) {
    const shift = byId.get(id);
    if (!shift) {
      items.push({ shiftId: id, ok: false, error: "Shift not found." });
      continue;
    }
    const err = validateOpAgainst(shift, input.op);
    if (err) {
      items.push({ shiftId: id, ok: false, error: err, previousStatus: shift.status });
      continue;
    }
    snapshots.set(id, cloneShift(shift));
    try {
      const previousStatus = shift.status;
      applyOpToShift(shift, input.op, input.now);
      items.push({ shiftId: id, ok: true, previousStatus, nextStatus: shift.status });
    } catch (e) {
      Object.assign(shift, snapshots.get(id)!);
      items.push({ shiftId: id, ok: false, error: e instanceof Error ? e.message : "Edit failed.", previousStatus: shift.status });
    }
  }

  const failed = items.filter((i) => !i.ok).length;
  const succeeded = items.filter((i) => i.ok).length;

  if (input.atomic && failed > 0) {
    restore();
    return {
      atomic: true,
      committed: false,
      items: items.map((i) =>
        i.ok
          ? { ...i, ok: false, error: "Rolled back because another item failed (atomic)." }
          : i,
      ),
      succeeded: 0,
      failed: items.length,
    };
  }

  return {
    atomic: input.atomic,
    committed: succeeded > 0,
    items,
    succeeded,
    failed,
  };
}
