import type { ScheduleTemplate, ScheduleTemplateSlot, ShiftDemand } from "@/lib/domain/workforce";
import { addDaysToDate, overlaps, zonedParts, zonedTimeToUtc } from "@/lib/workforce/intervals";

export type TemplateApplyMode = "draft_only";

export type TemplatePlannedShift = {
  slotIndex: number;
  workplaceId: string;
  workplaceLabel: string;
  roleTitle: string;
  startsAt: string;
  endsAt: string;
  timezone: string;
  requiredHeadcount: number;
  requiredSkills: string[];
  preferredSkills: string[];
  requiredQualifications: string[];
  breaks: { startsAt: string; endsAt: string; paid: boolean }[];
};

export type TemplateApplyConflict = {
  slotIndex: number;
  reason: string;
  existingShiftId: string;
  existingStatus: ShiftDemand["status"];
  planned: Pick<TemplatePlannedShift, "startsAt" | "endsAt" | "workplaceId" | "roleTitle">;
};

export type TemplateApplyPreview = {
  weekMonday: string;
  weekEnd: string;
  mode: TemplateApplyMode;
  planned: TemplatePlannedShift[];
  /** Published (or completed) overlaps — never overwritten; skipped on apply. */
  conflicts: TemplateApplyConflict[];
  /** Draft/cancelled overlaps reported for awareness; drafts still created. */
  softConflicts: TemplateApplyConflict[];
  creatable: number;
  skipped: number;
};

function slotKey(s: Pick<ScheduleTemplateSlot, "weekday" | "startMinutes" | "endMinutes" | "workplaceId" | "roleTitle" | "requiredHeadcount">) {
  return `${s.weekday}|${s.startMinutes}|${s.endMinutes}|${s.workplaceId}|${s.roleTitle}|${s.requiredHeadcount}`;
}

/** Build template slots from non-cancelled demands in a local week. */
export function slotsFromWeekDemands(demands: ShiftDemand[], weekMonday: string, timezoneFallback: string): ScheduleTemplateSlot[] {
  const weekEnd = addDaysToDate(weekMonday, 6);
  const seen = new Set<string>();
  const slots: ScheduleTemplateSlot[] = [];
  for (const shift of demands) {
    if (shift.status === "cancelled") continue;
    const tz = shift.timezone || timezoneFallback;
    const startZ = zonedParts(shift.startsAt, tz);
    const endZ = zonedParts(shift.endsAt, tz);
    if (startZ.date < weekMonday || startZ.date > weekEnd) continue;
    const slot: ScheduleTemplateSlot = {
      weekday: startZ.weekday,
      startMinutes: startZ.minutes,
      endMinutes: endZ.minutes,
      endsNextDay: startZ.date !== endZ.date,
      workplaceId: shift.workplaceId,
      workplaceLabel: shift.workplaceLabel,
      roleTitle: shift.roleTitle,
      requiredHeadcount: shift.requiredHeadcount,
      requiredSkills: [...shift.requiredSkills],
      preferredSkills: [...shift.preferredSkills],
      requiredQualifications: [...shift.requiredQualifications],
      timezone: tz,
      breaks: shift.breaks.map((b) => {
        const startMs = new Date(shift.startsAt).getTime();
        return {
          startOffsetMinutes: Math.round((new Date(b.startsAt).getTime() - startMs) / 60_000),
          endOffsetMinutes: Math.round((new Date(b.endsAt).getTime() - startMs) / 60_000),
          paid: b.paid,
        };
      }),
    };
    const key = slotKey(slot);
    if (seen.has(key)) continue;
    seen.add(key);
    slots.push(slot);
  }
  return slots.sort((a, b) => a.weekday - b.weekday || a.startMinutes - b.startMinutes || a.roleTitle.localeCompare(b.roleTitle));
}

export function materializeTemplateWeek(
  template: Pick<ScheduleTemplate, "slots">,
  weekMonday: string,
  opts?: { workplaceId?: string },
): TemplatePlannedShift[] {
  const weekEnd = addDaysToDate(weekMonday, 6);
  const planned: TemplatePlannedShift[] = [];
  template.slots.forEach((slot, slotIndex) => {
    if (opts?.workplaceId && slot.workplaceId !== opts.workplaceId) return;
    const date = addDaysToDate(weekMonday, slot.weekday);
    if (date < weekMonday || date > weekEnd) return;
    const endDate = slot.endsNextDay ? addDaysToDate(date, 1) : date;
    const startsAt = zonedTimeToUtc(date, slot.startMinutes, slot.timezone).toISOString();
    const endsAt = zonedTimeToUtc(endDate, slot.endMinutes, slot.timezone).toISOString();
    if (new Date(endsAt) <= new Date(startsAt)) return;
    const startMs = new Date(startsAt).getTime();
    planned.push({
      slotIndex,
      workplaceId: slot.workplaceId,
      workplaceLabel: slot.workplaceLabel,
      roleTitle: slot.roleTitle,
      startsAt,
      endsAt,
      timezone: slot.timezone,
      requiredHeadcount: slot.requiredHeadcount,
      requiredSkills: [...slot.requiredSkills],
      preferredSkills: [...slot.preferredSkills],
      requiredQualifications: [...slot.requiredQualifications],
      breaks: slot.breaks.map((b) => ({
        startsAt: new Date(startMs + b.startOffsetMinutes * 60_000).toISOString(),
        endsAt: new Date(startMs + b.endOffsetMinutes * 60_000).toISOString(),
        paid: b.paid,
      })),
    });
  });
  return planned;
}

function isHardConflictStatus(status: ShiftDemand["status"]) {
  return status === "published" || status === "completed";
}

/** Preview apply: published overlaps are hard conflicts (skipped); never overwritten. */
export function previewApplyScheduleTemplate(input: {
  template: Pick<ScheduleTemplate, "slots">;
  weekMonday: string;
  existingDemands: ShiftDemand[];
  orgId: string;
  workplaceId?: string;
  mode?: TemplateApplyMode;
}): TemplateApplyPreview {
  const mode = input.mode ?? "draft_only";
  const weekEnd = addDaysToDate(input.weekMonday, 6);
  const planned = materializeTemplateWeek(input.template, input.weekMonday, { workplaceId: input.workplaceId });
  const orgDemands = input.existingDemands.filter((d) => d.orgId === input.orgId && d.status !== "cancelled");
  const conflicts: TemplateApplyConflict[] = [];
  const softConflicts: TemplateApplyConflict[] = [];
  const creatablePlanned: TemplatePlannedShift[] = [];

  for (const p of planned) {
    const overlapping = orgDemands.filter(
      (d) => d.workplaceId === p.workplaceId && overlaps({ startsAt: p.startsAt, endsAt: p.endsAt }, d),
    );
    const hard = overlapping.find((d) => isHardConflictStatus(d.status));
    if (hard) {
      conflicts.push({
        slotIndex: p.slotIndex,
        reason: `Overlaps ${hard.status} shift ${hard.roleTitle}`,
        existingShiftId: hard.id,
        existingStatus: hard.status,
        planned: { startsAt: p.startsAt, endsAt: p.endsAt, workplaceId: p.workplaceId, roleTitle: p.roleTitle },
      });
      continue;
    }
    for (const soft of overlapping.filter((d) => d.status === "draft")) {
      softConflicts.push({
        slotIndex: p.slotIndex,
        reason: `Overlaps existing draft ${soft.roleTitle}`,
        existingShiftId: soft.id,
        existingStatus: soft.status,
        planned: { startsAt: p.startsAt, endsAt: p.endsAt, workplaceId: p.workplaceId, roleTitle: p.roleTitle },
      });
    }
    creatablePlanned.push(p);
  }

  return {
    weekMonday: input.weekMonday,
    weekEnd,
    mode,
    planned: creatablePlanned,
    conflicts,
    softConflicts,
    creatable: creatablePlanned.length,
    skipped: conflicts.length,
  };
}

/** Apply preview as draft demands. Caller supplies id/timestamps. Does not mutate existing published shifts. */
export function applyScheduleTemplateDrafts(input: {
  preview: TemplateApplyPreview;
  orgId: string;
  createdBy: string;
  now: string;
  newId: (prefix: string) => string;
}): { created: ShiftDemand[]; skipped: number } {
  if (input.preview.mode !== "draft_only") {
    throw new Error("Only draft_only apply mode is supported.");
  }
  const created: ShiftDemand[] = [];
  for (const p of input.preview.planned) {
    created.push({
      id: input.newId("shf"),
      orgId: input.orgId,
      workplaceId: p.workplaceId,
      workplaceLabel: p.workplaceLabel,
      roleTitle: p.roleTitle,
      requiredSkills: [...p.requiredSkills],
      preferredSkills: [...p.preferredSkills],
      requiredQualifications: [...p.requiredQualifications],
      startsAt: p.startsAt,
      endsAt: p.endsAt,
      timezone: p.timezone,
      requiredHeadcount: p.requiredHeadcount,
      breaks: p.breaks.map((b) => ({ ...b })),
      status: "draft",
      revision: 1,
      createdBy: input.createdBy,
      createdAt: input.now,
      updatedAt: input.now,
    });
  }
  return { created, skipped: input.preview.skipped };
}
