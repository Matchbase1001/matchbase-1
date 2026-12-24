import { describe, expect, it } from "vitest";
import type { CriterionResult, StaffingPlan, WeeklyAvailability } from "@/lib/domain/types";
import type { AttendanceEvent, ShiftAssignment } from "@/lib/domain/workforce";
import { screeningBrief } from "@/lib/matching/screening-brief";
import { hardBlocks, rosterFit } from "@/lib/matching/roster-fit";
import { reliabilityFor } from "@/lib/workforce/reliability";
import { slotsOf, validateDay } from "@/lib/interviews/booking";

const crit = (label: string, kind: "essential" | "preferred", weight: number, status: CriterionResult["status"]): CriterionResult => ({ requirementId: label, label, kind, weight, status, score: status === "met" ? 1 : status === "partial" ? 0.5 : 0, explanation: "", missing: [] });

describe("screening brief", () => {
  it("explains the rank from priorities and asks about the unknowns first", () => {
    const b = screeningBrief(
      { essential: "meets", preferenceScore: 82, criteria: [crit("Right to work", "essential", 0, "met"), crit("Available weekends", "preferred", 60, "met"), crit("Retail experience", "preferred", 30, "partial"), crit("RSA certificate", "preferred", 10, "unknown")] },
      { position: 3, of: 1200 },
    );
    expect(b.why[0]).toBe("Ranks 3 of 1200 with 82/100: meets your available weekends.");
    expect(b.why[1]).toContain("retail experience (partly)");
    expect(b.questions).toHaveLength(3);
    expect(b.questions[0]).toContain("retail experience");
    expect(b.questions[1]).toContain("RSA certificate");
  });
});

const av = (days: Partial<Record<string, { start: number; end: number | null }[]>>): WeeklyAvailability =>
  ({ timezone: "Australia/Melbourne", confirmations: [], days: Object.fromEntries(["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((d) => [d, days[d] ? { status: "available", blocks: days[d] } : { status: "unavailable", blocks: [] }])) }) as unknown as WeeklyAvailability;

describe("roster fit", () => {
  it("rates applicants by the hardest-to-fill blocks they can cover", () => {
    const closed = { open: null, close: null, needs: [] };
    const plan = { days: { mon: closed, tue: closed, wed: closed, thu: closed, fri: closed, sat: { open: 600, close: 1260, needs: [{ start: 600, end: 1020, people: 4 }] }, sun: { open: 600, close: 1260, needs: [{ start: 1020, end: 1260, people: 2 }] } } } as unknown as StaffingPlan;
    const team = [av({ sat: [{ start: 540, end: 1080 }] })];
    const blocks = hardBlocks(plan, team);
    expect(blocks.map((b) => [b.day, b.short])).toEqual([["sat", 3.5], ["sun", 2]]);
    expect(rosterFit(av({ sat: [{ start: 600, end: null }] }), blocks).fit).toBe(64);
    expect(rosterFit(av({ sat: [{ start: 600, end: null }], sun: [{ start: 900, end: 1320 }] }), blocks).fit).toBe(100);
    expect(rosterFit(null, blocks).label).toBe("No availability given yet");
  });
});

describe("reliability", () => {
  const now = Date.parse("2027-03-01T00:00:00Z");
  const sh = (id: string, day: number, status = "confirmed", updatedAt?: string): ShiftAssignment => {
    const s = new Date(Date.parse("2027-02-01T00:00:00Z") + day * 86_400_000);
    return { id, employeeId: "e", startsAt: s.toISOString(), endsAt: new Date(s.getTime() + 4 * 3_600_000).toISOString(), status, updatedAt: updatedAt ?? "2027-01-20T00:00:00Z" } as ShiftAssignment;
  };
  const inAt = (aid: string, iso: string) => ({ employeeId: "e", kind: "clock_in", assignmentId: aid, deviceAt: iso }) as AttendanceEvent;
  it("scores turning up, punctuality and late drops", () => {
    const r = reliabilityFor({
      employeeId: "e",
      now,
      assignments: [sh("a", 0), sh("b", 1), sh("c", 2), sh("d", 3), sh("x", 5, "withdrawn", "2027-02-05T20:00:00Z")],
      attendance: [inAt("a", "2027-02-01T00:00:00Z"), inAt("b", "2027-02-02T00:20:00Z"), inAt("c", "2027-02-03T00:01:00Z")],
      timesheets: [],
    });
    expect([r.shifts, r.onTime, r.late, r.noShows, r.lateDrops]).toEqual([4, 2, 1, 1, 1]);
    expect(r.score).toBe(69);
  });
  it("is 'new' with under three shifts", () => {
    expect(reliabilityFor({ employeeId: "e", now, assignments: [sh("a", 0)], attendance: [], timesheets: [] }).score).toBeNull();
  });
});

describe("interview days", () => {
  it("cuts a day into slots and checks the inputs", () => {
    const slots = slotsOf({ id: "d", orgId: "o", jobId: "j", date: "2027-01-12", start: 600, end: 660, slotMinutes: 15, capacity: 2, format: "onsite", locationOrLink: "REB", interviewerIds: [], timezone: "Australia/Melbourne", createdAt: "" });
    expect(slots.map((s) => s.startsAt)).toEqual(["2027-01-11T23:00:00.000Z", "2027-01-11T23:15:00.000Z", "2027-01-11T23:30:00.000Z", "2027-01-11T23:45:00.000Z"]);
    expect(validateDay({ date: "2027-01-12", start: 600, end: 610, slotMinutes: 15, capacity: 1, locationOrLink: "REB" })).toBe("The day is shorter than one slot.");
  });
});

import { fillRoster } from "@/lib/matching/roster-fit";
describe("fill my roster", () => {
  it("picks the smallest group covering every hard block", () => {
    const blocks = [
      { day: "sat" as const, start: 600, end: 1020, short: 1 },
      { day: "sun" as const, start: 600, end: 1020, short: 1 },
      { day: "fri" as const, start: 1080, end: 1260, short: 1 },
    ];
    const pool = [
      { id: "a", score: 90, availability: av({ sat: [{ start: 540, end: 1080 }] }) },
      { id: "b", score: 70, availability: av({ sat: [{ start: 540, end: null }], sun: [{ start: 540, end: null }] }) },
      { id: "c", score: 80, availability: av({ fri: [{ start: 1020, end: 1320 }] }) },
    ];
    const r = fillRoster(blocks, pool);
    expect(r.picked).toEqual(["b", "c"]);
    expect([r.covered, r.of]).toEqual([3, 3]);
  });
});
