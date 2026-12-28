import { describe, expect, it } from "vitest";
import { emptyStaffingPlan } from "@/lib/workforce/auto-roster";
import { rosterGaps } from "@/lib/workforce/roster-gaps";
import { zonedTimeToUtc } from "@/lib/workforce/intervals";
import type { ShiftAssignment, ShiftDemand } from "@/lib/domain/workforce";

const TZ = "Australia/Melbourne";
const at = (date: string, h: number) => zonedTimeToUtc(date, h * 60, TZ).toISOString();

describe("roster gaps (Still missing row)", () => {
  it("lists the uncovered times per day and open places on shifts", () => {
    const plan = emptyStaffingPlan();
    plan.days.mon = { open: 600, close: 1140, needs: [{ start: 600, end: 1140, people: 2 }] };
    plan.days.sun = { open: 660, close: 1140, needs: [] };
    const shift = { id: "s1", orgId: "o", workplaceId: "wp", workplaceLabel: "x", roleTitle: "Team member", requiredSkills: [], preferredSkills: [], requiredQualifications: [], startsAt: at("2026-12-28", 10), endsAt: at("2026-12-28", 19), timezone: TZ, requiredHeadcount: 2, breaks: [], status: "draft", revision: 1, createdBy: "m", createdAt: "", updatedAt: "" } as ShiftDemand;
    const a = { id: "a1", orgId: "o", shiftId: "s1", employeeId: "e1", startsAt: at("2026-12-28", 10), endsAt: at("2026-12-28", 19), status: "proposed", version: 1, createdAt: "", updatedAt: "" } as ShiftAssignment;
    const days = rosterGaps({ plan, weekMonday: "2026-12-28", timeZone: TZ, workplaceId: "wp", shifts: [shift], assignments: [a] });
    expect(days[0]!.gaps).toEqual([{ startMinutes: 600, endMinutes: 1140, missing: 1 }]);
    expect(days[0]!.openShifts.map((o) => o.open)).toEqual([1]);
    // Sunday is open with no times: one person needed all day, nobody rostered.
    expect(days[6]!.gaps).toEqual([{ startMinutes: 660, endMinutes: 1140, missing: 1 }]);
    // Tuesday is closed and has no shifts: nothing to show.
    expect(days[1]!.planned).toBe(false);
  });
});
