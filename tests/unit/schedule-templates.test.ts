import { describe, expect, it } from "vitest";
import type { ScheduleTemplate, ShiftDemand } from "@/lib/domain/workforce";
import {
  applyScheduleTemplateDrafts,
  previewApplyScheduleTemplate,
  slotsFromWeekDemands,
} from "@/lib/workforce/schedule-templates";

const baseDemand = (over: Partial<ShiftDemand> = {}): ShiftDemand =>
  ({
    id: "shf_1",
    orgId: "org_x",
    workplaceId: "wp_main",
    workplaceLabel: "Main",
    roleTitle: "Barista",
    requiredSkills: [],
    preferredSkills: [],
    requiredQualifications: [],
    // Mon 9 Nov 2026 09:00–17:00 Australia/Sydney (AEDT, UTC+11)
    startsAt: "2026-11-08T22:00:00.000Z",
    endsAt: "2026-11-09T06:00:00.000Z",
    timezone: "Australia/Sydney",
    requiredHeadcount: 2,
    breaks: [],
    status: "draft",
    revision: 1,
    createdBy: "usr_x",
    createdAt: "2026-11-01T00:00:00.000Z",
    updatedAt: "2026-11-01T00:00:00.000Z",
    ...over,
  }) as ShiftDemand;

describe("schedule templates", () => {
  it("builds slots from a week of demands", () => {
    const slots = slotsFromWeekDemands(
      [
        baseDemand(),
        baseDemand({
          id: "shf_2",
          // Tue 10 Nov 2026 09:00–17:00 Sydney
          startsAt: "2026-11-09T22:00:00.000Z",
          endsAt: "2026-11-10T06:00:00.000Z",
          roleTitle: "Supervisor",
        }),
      ],
      "2026-11-09",
      "Australia/Sydney",
    );
    expect(slots.length).toBe(2);
    expect(slots[0]!.weekday).toBe(0);
    expect(slots[0]!.roleTitle).toBe("Barista");
    expect(slots[1]!.weekday).toBe(1);
    expect(slots[1]!.roleTitle).toBe("Supervisor");
  });

  it("preview skips published overlaps and never overwrites them", () => {
    const template: Pick<ScheduleTemplate, "slots"> = {
      slots: slotsFromWeekDemands([baseDemand({ status: "published" })], "2026-11-09", "Australia/Sydney"),
    };
    expect(template.slots.length).toBe(1);

    const existingPublished = baseDemand({
      id: "shf_pub",
      status: "published",
      // Same local Monday pattern on the following week
      startsAt: "2026-11-15T22:00:00.000Z",
      endsAt: "2026-11-16T06:00:00.000Z",
    });

    const preview = previewApplyScheduleTemplate({
      template,
      weekMonday: "2026-11-16",
      existingDemands: [existingPublished],
      orgId: "org_x",
      mode: "draft_only",
    });

    expect(preview.creatable).toBe(0);
    expect(preview.skipped).toBe(1);
    expect(preview.conflicts[0]?.existingShiftId).toBe("shf_pub");
    expect(preview.conflicts[0]?.existingStatus).toBe("published");

    const applied = applyScheduleTemplateDrafts({
      preview,
      orgId: "org_x",
      createdBy: "usr_x",
      now: "2026-11-03T00:00:00.000Z",
      newId: (p) => `${p}_new`,
    });
    expect(applied.created).toHaveLength(0);
    expect(applied.skipped).toBe(1);
    // Published demand untouched
    expect(existingPublished.status).toBe("published");
    expect(existingPublished.id).toBe("shf_pub");
  });

  it("creates drafts when only soft (draft) overlaps exist", () => {
    const template: Pick<ScheduleTemplate, "slots"> = {
      slots: slotsFromWeekDemands([baseDemand()], "2026-11-09", "Australia/Sydney"),
    };
    const existingDraft = baseDemand({
      id: "shf_draft",
      status: "draft",
      startsAt: "2026-11-15T22:00:00.000Z",
      endsAt: "2026-11-16T06:00:00.000Z",
    });
    const preview = previewApplyScheduleTemplate({
      template,
      weekMonday: "2026-11-16",
      existingDemands: [existingDraft],
      orgId: "org_x",
    });
    expect(preview.creatable).toBe(1);
    expect(preview.skipped).toBe(0);
    expect(preview.softConflicts.length).toBeGreaterThan(0);

    const { created } = applyScheduleTemplateDrafts({
      preview,
      orgId: "org_x",
      createdBy: "usr_x",
      now: "2026-11-03T00:00:00.000Z",
      newId: (p) => `${p}_created`,
    });
    expect(created).toHaveLength(1);
    expect(created[0]!.status).toBe("draft");
    expect(created[0]!.roleTitle).toBe("Barista");
  });
});
