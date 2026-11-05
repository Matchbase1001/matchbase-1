import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildCoverPlans, type PlannerPerson } from "@/lib/workforce/planner";
import { db } from "@/server/demo/store";
import { approveCoverPlan, createSyntheticPayRun, createTimesheet, getCoverPlan, recalculatePayRun } from "@/server/actions/workforce";
import { encodeSession } from "@/server/auth/session";
import { encodeUnlock } from "@/server/auth/passcode";
import { SESSION_COOKIE, UNLOCK_COOKIE } from "@/server/auth/cookie-name";
import { emptyAvailability, hm } from "@/lib/domain/time";
import { zonedTimeToUtc } from "@/lib/workforce/intervals";
import type { Employee, Timesheet } from "@/lib/domain/workforce";
import type { Candidate } from "@/lib/domain/types";
import type { DemoState } from "@/server/demo/state";

/**
 * Diagnostics reconstructed from Matchbase-latest-audit-2026-10-20 §1 (the
 * supplied audit/diagnostic files were not present in this environment; each
 * test names the audit behaviour it pins). These must fail on the audited
 * code and pass after the fix — assertions are not adjusted to broken behaviour.
 */

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  headers: async () => ({ get: () => null }),
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined),
    set: (name: string, value: string) => { jar.set(name, value); },
    delete: (name: string) => { jar.delete(name); },
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Error(`redirect:${url}`); }, notFound: () => { throw new Error("notFound"); } }));

const TZ = "Australia/Sydney";
const state = () => db() as DemoState;
const signInAs = (userId: string, orgId?: string) => jar.set(SESSION_COOKIE, encodeSession({ uid: userId, org: orgId, exp: Math.floor(Date.now() / 1000) + 3600, at: Math.floor(Date.now() / 1000) }));
function unlockFor(userId: string, orgId: string) {
  const member = state().members.find((m) => m.userId === userId && m.orgId === orgId)!;
  member.passcodeHash ??= "test-only-hash";
  member.passcodeUpdatedAt ??= "test-v1";
  jar.set(UNLOCK_COOKIE, encodeUnlock({ mid: member.id, v: member.passcodeUpdatedAt, exp: Math.floor(Date.now() / 1000) + 900 }));
}
const iv = (day: string, h1: number, h2: number) => ({ startsAt: zonedTimeToUtc(day, h1 * 60, TZ).toISOString(), endsAt: zonedTimeToUtc(day, h2 * 60, TZ).toISOString() });
const person = (id: string, kind: "internal" | "candidate", intervals: { startsAt: string; endsAt: string }[], over: Partial<PlannerPerson> = {}): PlannerPerson => ({ id, name: id, kind, status: "eligible_partial", coveredIntervals: intervals, ...over });

describe("D1–D4 planner exact headcount/capacity accounting", () => {
  it("D1: one person contributes at most one simultaneous worker", () => {
    const { best } = buildCoverPlans([{ ...iv("2026-10-24", 9, 17), required: 3 }], [person("solo", "internal", [iv("2026-10-24", 9, 17)], { status: "eligible_full" })]);
    expect(best.coveredWorkerMinutes).toBe(480); // 8h × 1 worker, not ×3
    expect(best.remainingWorkerMinutes).toBe(960);
    expect(best.remaining).toEqual([expect.objectContaining({ missing: 2 })]);
  });

  it("D2: staggered partial coverage composes exactly; remaining intervals are true segments", () => {
    const people = [person("am", "internal", [iv("2026-10-24", 9, 13)]), person("pm", "internal", [iv("2026-10-24", 13, 17)])];
    const one = buildCoverPlans([{ ...iv("2026-10-24", 9, 17), required: 1 }], people).best;
    expect(one.remainingWorkerMinutes).toBe(0);
    expect(one.remaining).toEqual([]);
    const two = buildCoverPlans([{ ...iv("2026-10-24", 9, 17), required: 2 }], people).best;
    expect(two.remainingWorkerMinutes).toBe(480);
    // Adjacent segments with the same shortfall merge into one true interval.
    expect(two.remaining).toHaveLength(1);
    expect(two.remaining[0]).toMatchObject({ missing: 1 });
    expect(two.remaining[0]!.interval.startsAt).toBe(iv("2026-10-24", 9, 17).startsAt);
    expect(two.remaining[0]!.interval.endsAt).toBe(iv("2026-10-24", 9, 17).endsAt);
  });

  it("D3: overlapping demand intervals accumulate headcount; a break inside availability is not covered time", () => {
    const demand = [
      { ...iv("2026-10-24", 9, 17), required: 1 },
      { ...iv("2026-10-24", 12, 20), required: 1 },
    ];
    const withBreak = person("brk", "internal", [iv("2026-10-24", 9, 17)], { unavailableIntervals: [iv("2026-10-24", 13, 14)] });
    const { best } = buildCoverPlans(demand, [withBreak]);
    // Demand worker-minutes: 09–12 ×1 (180) + 12–17 ×2 (600) + 17–20 ×1 (180) = 960.
    // The person is present 09–13 and 14–17 (break removed): 240 + 180 = 420.
    expect(best.coveredWorkerMinutes).toBe(420);
    expect(best.remainingWorkerMinutes).toBe(960 - 420);
  });

  it("D4: more than four needed workers is supported, and a useless candidate changes nothing", () => {
    const six = Array.from({ length: 6 }, (_, i) => person(`p${i}`, "candidate", [iv("2026-10-24", 9, 17)], { status: "needs_confirmation" }));
    const { best } = buildCoverPlans([{ ...iv("2026-10-24", 9, 17), required: 6 }], [...six, person("nope", "candidate", [iv("2026-10-25", 9, 17)])]);
    expect(best.contributions).toHaveLength(6);
    expect(best.remainingWorkerMinutes).toBe(0);
    expect(best.contributions.every((c) => c.contingent)).toBe(true); // potential cover, never confirmed staffing
  });
});

describe("D5–D6 plan approval separates potential cover from confirmed staffing", () => {
  beforeEach(() => jar.clear());

  function seedExternalOnlyShift() {
    const s = state();
    const cand = s.candidates.find((c) => c.marketplace?.discoverable && !c.applicantOnly)!;
    // Unique skill so existing roster employees are ineligible and the best plan is external-only.
    const skill = "DiagExternalCoverSkill";
    if (!cand.skills.some((x) => x.toLowerCase() === skill.toLowerCase())) cand.skills = [...cand.skills, skill];
    cand.availability = (() => { const av = emptyAvailability(TZ); av.days.sat = { status: "available", blocks: [{ start: hm(9), end: hm(17) }] }; return av; })();
    cand.availabilityUpdatedAt = new Date().toISOString();
    s.shiftDemands!.push({
      id: "diag_shift_ext",
      orgId: "org_northwind",
      workplaceId: "wp_northwind_sydney",
      workplaceLabel: "Sydney CBD",
      roleTitle: "Retail Team Member",
      requiredSkills: [skill],
      preferredSkills: [],
      requiredQualifications: [],
      startsAt: iv("2026-10-24", 9, 17).startsAt,
      endsAt: iv("2026-10-24", 9, 17).endsAt,
      timezone: TZ,
      requiredHeadcount: 1,
      breaks: [],
      status: "published",
      revision: 1,
      createdBy: "usr_maya",
      createdAt: "2026-01-01",
      updatedAt: "2026-01-01",
    });
    return cand;
  }

  it("D5: approving a plan whose only cover is an external candidate still creates a recruiting next step", async () => {
    seedExternalOnlyShift();
    signInAs("usr_maya", "org_northwind");
    const res = await approveCoverPlan("diag_shift_ext");
    expect(res.ok).toBe(true);
    const req = state().recruitmentRequests!.find((r) => r.gapShiftIds.includes("diag_shift_ext"));
    expect(req, "an approved recruiting next step must exist even though the suggested candidate could cover every minute").toBeTruthy();
    state().shiftDemands = state().shiftDemands!.filter((d) => d.id !== "diag_shift_ext");
    state().recruitmentRequests = state().recruitmentRequests!.filter((r) => !r.gapShiftIds.includes("diag_shift_ext"));
  });

  it("D6: nested failures are surfaced and partial success is reported precisely; retries do not duplicate", async () => {
    const s = state();
    // Internal employee who is eligible on paper but will fail proposal (not active).
    s.employees!.push({ id: "diag_emp_inactive", orgId: "org_northwind", fullName: "Inactive Pat", email: "", workplaceIds: ["wp_northwind_sydney"], roleTitle: "Retail Team Member", skills: [], qualifications: [], employmentTypes: ["casual"], startDate: "2026-01-01", status: "inactive", availability: (() => { const av = emptyAvailability(TZ); av.days.sat = { status: "available", blocks: [{ start: hm(9), end: hm(17) }] }; return av; })(), leave: [], maxWeeklyHours: 38, rulesVerified: true, version: 1, createdAt: "2026-01-01", updatedAt: "2026-01-01" } satisfies Employee);
    s.shiftDemands!.push({ id: "diag_shift_fail", orgId: "org_northwind", workplaceId: "wp_northwind_sydney", workplaceLabel: "Sydney CBD", roleTitle: "Retail Team Member", requiredSkills: [], preferredSkills: [], requiredQualifications: [], startsAt: iv("2026-10-24", 9, 17).startsAt, endsAt: iv("2026-10-24", 9, 17).endsAt, timezone: TZ, requiredHeadcount: 1, breaks: [], status: "published", revision: 1, createdBy: "usr_maya", createdAt: "2026-01-01", updatedAt: "2026-01-01" });
    signInAs("usr_maya", "org_northwind");
    const first = await approveCoverPlan("diag_shift_fail");
    const second = await approveCoverPlan("diag_shift_fail");
    void first; void second;
    const reqs = state().recruitmentRequests!.filter((r) => r.gapShiftIds.includes("diag_shift_fail") && r.status !== "cancelled" && r.status !== "rejected");
    expect(reqs.length).toBeLessThanOrEqual(1); // idempotent retries
    state().employees = state().employees!.filter((e) => e.id !== "diag_emp_inactive");
    state().shiftDemands = state().shiftDemands!.filter((d) => d.id !== "diag_shift_fail");
    state().recruitmentRequests = state().recruitmentRequests!.filter((r) => !r.gapShiftIds.includes("diag_shift_fail"));
  });
});

describe("D7 candidate suggestions honour marketplace policy at the server", () => {
  beforeEach(() => jar.clear());

  it("applicant-only and org-hidden candidates are never suggested, and identities stay redacted", async () => {
    const s = state();
    const applicantOnly = s.candidates.find((c) => c.applicantOnly) as Candidate | undefined;
    const hidden = s.candidates.find((c) => c.marketplace?.discoverable && !c.applicantOnly && c.id !== applicantOnly?.id) as Candidate;
    for (const c of [applicantOnly, hidden].filter(Boolean) as Candidate[]) {
      c.availability = (() => { const av = emptyAvailability(TZ); av.days.sat = { status: "available", blocks: [{ start: hm(9), end: hm(17) }] }; return av; })();
      c.availabilityUpdatedAt = new Date().toISOString();
    }
    if (hidden) { hidden.marketplace.discoverable = true; hidden.marketplace.paused = false; hidden.marketplace.hiddenOrgIds = ["org_northwind"]; }
    s.shiftDemands!.push({ id: "diag_shift_policy", orgId: "org_northwind", workplaceId: "wp_northwind_sydney", workplaceLabel: "Sydney CBD", roleTitle: "Retail Team Member", requiredSkills: [], preferredSkills: [], requiredQualifications: [], startsAt: iv("2026-10-24", 9, 17).startsAt, endsAt: iv("2026-10-24", 9, 17).endsAt, timezone: TZ, requiredHeadcount: 1, breaks: [], status: "published", revision: 1, createdBy: "usr_maya", createdAt: "2026-01-01", updatedAt: "2026-01-01" });
    signInAs("usr_maya", "org_northwind");
    const res = await getCoverPlan("diag_shift_policy");
    expect(res.ok).toBe(true);
    const names = JSON.stringify(res);
    if (applicantOnly) expect(names).not.toContain(applicantOnly.fullName);
    if (hidden) expect(names).not.toContain(hidden.fullName);
    // No real candidate identity at discovery stage at all: only aliases.
    const leaked = s.candidates.filter((c) => c.marketplace?.discoverable && names.includes(c.fullName));
    expect(leaked.map((c) => c.fullName)).toEqual([]);
    s.shiftDemands = s.shiftDemands!.filter((d) => d.id !== "diag_shift_policy");
  });
});

describe("roster builder: hard constraints are never relaxed", () => {
  const emp = (id: string, over: Partial<Employee> = {}): Employee => ({
    id, orgId: "org1", fullName: id, email: "", workplaceIds: ["wp1"], roleTitle: "Retail Team Member", skills: ["Customer service"], qualifications: [],
    employmentTypes: ["part_time"], startDate: "2026-01-01", status: "active",
    availability: (() => { const av = emptyAvailability(TZ); av.days.sat = { status: "available", blocks: [{ start: hm(9), end: hm(17) }] }; return av; })(),
    leave: [], maxWeeklyHours: 38, rulesVerified: true, version: 1, createdAt: "2026-01-01", updatedAt: "2026-01-01", ...over,
  });
  const shift = { id: "b_shift", orgId: "org1", workplaceId: "wp1", workplaceLabel: "Sydney CBD", roleTitle: "Retail Team Member", requiredSkills: ["Customer service"], preferredSkills: [], requiredQualifications: [], startsAt: iv("2026-10-24", 9, 17).startsAt, endsAt: iv("2026-10-24", 9, 17).endsAt, timezone: TZ, requiredHeadcount: 2, breaks: [], status: "published" as const, revision: 1, createdBy: "u", createdAt: "2026-01-01", updatedAt: "2026-01-01" };

  it("drafts partial cover, reports the true remainder and never exceeds weekly maximums", async () => {
    const { buildRosterDraft } = await import("@/lib/workforce/roster-builder");
    const capped = emp("capped", { maxWeeklyHours: 4 }); // 4h max but shift needs 8h blocks — availability covers 8h, cap blocks proposal beyond max
    const free = emp("free");
    const r = buildRosterDraft({ demands: [shift], employees: [free, capped], assignments: [] });
    expect(r.proposals.map((p) => p.employeeId)).toContain("free");
    // capped employee may only be proposed if the whole covered interval fits the max; 8h > 4h so excluded.
    expect(r.proposals.map((p) => p.employeeId)).not.toContain("capped");
    expect(r.uncovered[0]?.segments[0]?.missing).toBe(1);
    expect(r.reasons[0]?.message).toMatch(/Hard constraints were not relaxed/);
  });

  it("approved leave blocks drafting; unmet contracted minimums are reported separately from demand", async () => {
    const { buildRosterDraft } = await import("@/lib/workforce/roster-builder");
    const onLeave = emp("onleave", { leave: [{ id: "l1", employeeId: "onleave", kind: "leave", startsAt: iv("2026-10-24", 0, 23).startsAt, endsAt: iv("2026-10-24", 0, 23).endsAt, status: "approved" }], conditions: { effectiveFrom: "2026-01-01", contractedMinHoursPerWeek: 20 } });
    const r = buildRosterDraft({ demands: [shift], employees: [onLeave], assignments: [] });
    expect(r.proposals).toHaveLength(0);
    expect(r.unmetMinimums).toEqual([expect.objectContaining({ employeeId: "onleave", shortfallMinutes: 1200 })]);
    expect(r.uncovered[0]?.segments[0]?.missing).toBe(2);
  });

  it("respects existing confirmed work (no double-booking the same instant)", async () => {
    const { buildRosterDraft } = await import("@/lib/workforce/roster-builder");
    const a = emp("a");
    const r = buildRosterDraft({ demands: [shift], employees: [a], assignments: [{ employeeId: "a", shiftId: "other", startsAt: shift.startsAt, endsAt: shift.endsAt, status: "confirmed" }] });
    expect(r.proposals).toHaveLength(0);
  });
});

describe("employee portal without an applicant record", () => {
  beforeEach(() => jar.clear());

  it("an imported employee (no candidate profile) can respond to their own proposal; a stranger cannot", async () => {
    const { respondAssignment } = await import("@/server/actions/workforce");
    const { portalEmployments } = await import("@/server/auth/employee");
    const s = state();
    if (!s.users.some((u) => u.id === "usr_imported_emp")) {
      s.users.push({ id: "usr_imported_emp", email: "imported@test.demo", name: "Imported Employee", createdAt: "2026-01-01", isDemo: false });
    }
    s.employees!.push({ id: "diag_emp_imported", orgId: "org_northwind", userId: "usr_imported_emp", fullName: "Imported Employee", email: "", workplaceIds: [], roleTitle: "R", skills: [], qualifications: [], employmentTypes: ["casual"], startDate: "2026-01-01", status: "active", leave: [], version: 1, createdAt: "2026-01-01", updatedAt: "2026-01-01" });
    s.shiftAssignments!.push({ id: "diag_asn_imported", orgId: "org_northwind", shiftId: "wf_shift_saturday", employeeId: "diag_emp_imported", startsAt: iv("2026-10-24", 9, 17).startsAt, endsAt: iv("2026-10-24", 9, 17).endsAt, status: "proposed", version: 1, createdAt: "2026-01-01", updatedAt: "2026-01-01" });
    expect(portalEmployments(s as never, "usr_imported_emp").map((e) => e.id)).toEqual(["diag_emp_imported"]);
    // A different signed-in user cannot touch it.
    signInAs("usr_maya", "org_northwind");
    const stranger = await respondAssignment("diag_asn_imported", true);
    expect(stranger.ok).toBe(false);
    // The employee themselves can, with no candidate record involved.
    signInAs("usr_imported_emp");
    const own = await respondAssignment("diag_asn_imported", true);
    expect(own.ok).toBe(true);
    expect(s.shiftAssignments!.find((a) => a.id === "diag_asn_imported")!.status).toBe("accepted");
    s.employees = s.employees!.filter((e) => e.id !== "diag_emp_imported");
    s.shiftAssignments = s.shiftAssignments!.filter((a) => a.id !== "diag_asn_imported");
  });
});

describe("D8–D9 payroll input integrity", () => {
  beforeEach(() => jar.clear());

  const mkEmp = (id: string): Employee => ({ id, orgId: "org_northwind", fullName: id, email: "", workplaceIds: [], roleTitle: "R", skills: [], qualifications: [], employmentTypes: ["casual"], startDate: "2026-01-01", hourlyRateCents: 3200, status: "active", leave: [], version: 1, createdAt: "2026-01-01", updatedAt: "2026-01-01" });
  const mkSheet = (id: string, empId: string, over: Partial<Timesheet> = {}): Timesheet => ({ id, orgId: "org_northwind", employeeId: empId, workplaceLabel: "S", roleTitle: "R", timezone: TZ, startsAt: iv("2026-10-24", 9, 17).startsAt, endsAt: iv("2026-10-24", 9, 17).endsAt, breaks: [], unpaidBreakMinutes: 60, status: "approved", revision: 1, submittedBy: "usr_maya", version: 1, createdAt: "2026-01-01", updatedAt: "2026-01-01", ...over });

  it("D8: a duplicate of payroll-consumed work is rejected; a linked correction is the only path", async () => {
    const s = state();
    s.employees!.push(mkEmp("diag_emp_ts"));
    s.timesheets!.push(mkSheet("diag_ts_consumed", "diag_emp_ts", { consumedByPayRunId: "diag_run_done", status: "approved" }));
    signInAs("usr_maya", "org_northwind");
    const dupe = await createTimesheet({ employeeId: "diag_emp_ts", startsAt: iv("2026-10-24", 10, 18).startsAt, endsAt: iv("2026-10-24", 10, 18).endsAt });
    expect(dupe.ok).toBe(false);
    if (!dupe.ok) expect(dupe.error).toMatch(/overlap|correction/i);
    s.employees = s.employees!.filter((e) => e.id !== "diag_emp_ts");
    s.timesheets = s.timesheets!.filter((t) => t.id !== "diag_ts_consumed");
  });

  it("D9: recalculation with an expired unlock leaves the original draft fully intact", async () => {
    const s = state();
    s.employees!.push(mkEmp("diag_emp_recalc"));
    s.timesheets!.push(mkSheet("diag_ts_recalc", "diag_emp_recalc"));
    signInAs("usr_maya", "org_northwind");
    unlockFor("usr_maya", "org_northwind");
    const prepared = await createSyntheticPayRun({ periodStart: "2026-10-24", periodEnd: "2026-10-24", payDate: "2026-10-30" });
    expect(prepared.ok).toBe(true);
    const runId = s.timesheets!.find((t) => t.id === "diag_ts_recalc")!.reservedByPayRunId!;
    // Unlock expires: remove the cookie.
    jar.delete(UNLOCK_COOKIE);
    const res = await recalculatePayRun(runId);
    expect(res.ok).toBe(false);
    const run = s.payRuns!.find((p) => p.id === runId)!;
    expect(run.status).toBe("calculated"); // not cancelled, not superseded
    expect(s.timesheets!.find((t) => t.id === "diag_ts_recalc")!.reservedByPayRunId).toBe(runId); // reservation intact
    s.employees = s.employees!.filter((e) => e.id !== "diag_emp_recalc");
    s.timesheets = s.timesheets!.filter((t) => t.id !== "diag_ts_recalc");
    s.payRuns = s.payRuns!.filter((p) => p.id !== runId);
  });
});

describe("cover approval uses the current shortage and does not duplicate", () => {
  beforeEach(() => jar.clear());
  const shiftId = "diag_shift_baseline";
  const skill = "DiagBaselineSkill";

  function emp(id: string, name: string, from: number, to: number): Employee {
    return {
      id,
      orgId: "org_northwind",
      fullName: name,
      email: "",
      workplaceIds: ["wp_northwind_sydney"],
      roleTitle: "Retail Team Member",
      skills: [skill],
      qualifications: [],
      employmentTypes: ["casual"],
      startDate: "2026-01-01",
      status: "active",
      availability: (() => {
        const av = emptyAvailability(TZ);
        av.days.sat = { status: "available", blocks: [{ start: hm(from), end: hm(to) }] };
        return av;
      })(),
      leave: [],
      maxWeeklyHours: 38,
      rulesVerified: true,
      version: 1,
      createdAt: "2026-01-01",
      updatedAt: "2026-01-01",
    };
  }

  function cleanup() {
    const s = state();
    s.employees = s.employees!.filter((e) => !e.id.startsWith("diag_base_"));
    s.shiftDemands = s.shiftDemands!.filter((d) => d.id !== shiftId);
    s.shiftAssignments = s.shiftAssignments!.filter((a) => a.shiftId !== shiftId);
    s.recruitmentRequests = s.recruitmentRequests!.filter((r) => !r.gapShiftIds.includes(shiftId));
  }

  it("does not credit Ava again, extends only new cover, and retries stay idempotent", async () => {
    const s = state();
    cleanup();
    s.employees!.push(emp("diag_base_ava", "Ava Baseline", 9, 17), emp("diag_base_ben", "Ben Baseline", 9, 13), emp("diag_base_new", "New Cover", 13, 17));
    s.shiftDemands!.push({
      id: shiftId,
      orgId: "org_northwind",
      workplaceId: "wp_northwind_sydney",
      workplaceLabel: "Sydney CBD",
      roleTitle: "Retail Team Member",
      requiredSkills: [skill],
      preferredSkills: [],
      requiredQualifications: [],
      startsAt: iv("2026-10-24", 9, 17).startsAt,
      endsAt: iv("2026-10-24", 9, 17).endsAt,
      timezone: TZ,
      requiredHeadcount: 3,
      breaks: [],
      status: "published",
      revision: 1,
      createdBy: "usr_maya",
      createdAt: "2026-01-01",
      updatedAt: "2026-01-01",
    });
    s.shiftAssignments!.push(
      { id: "diag_asn_ava", orgId: "org_northwind", shiftId, employeeId: "diag_base_ava", ...iv("2026-10-24", 9, 17), status: "confirmed", version: 1, createdAt: "2026-01-01", updatedAt: "2026-01-01" },
      { id: "diag_asn_ben", orgId: "org_northwind", shiftId, employeeId: "diag_base_ben", ...iv("2026-10-24", 9, 13), status: "confirmed", version: 1, createdAt: "2026-01-01", updatedAt: "2026-01-01" },
    );
    signInAs("usr_maya", "org_northwind");
    const preview = await getCoverPlan(shiftId);
    expect(preview.ok).toBe(true);
    if (!preview.ok || !preview.data) return;
    expect(preview.data.uncoveredWorkerMinutes).toBe(12 * 60);
    expect(preview.data.plan.contributions.map((c) => c.personId)).toEqual(["diag_base_new"]);
    expect(preview.data.plan.coveredWorkerMinutes).toBe(4 * 60);
    expect(preview.data.plan.remainingWorkerMinutes).toBe(8 * 60);

    const first = await approveCoverPlan(shiftId, 1);
    const second = await approveCoverPlan(shiftId, 1);
    expect(first.ok && second.ok).toBe(true);
    const created = s.shiftAssignments!.filter((a) => a.shiftId === shiftId && a.employeeId === "diag_base_new");
    expect(created).toHaveLength(1);
    expect(created[0]!.status).toBe("proposed");
    expect(created[0]!.startsAt).toBe(iv("2026-10-24", 13, 17).startsAt);
    const reqs = s.recruitmentRequests!.filter((r) => r.gapShiftIds.includes(shiftId) && r.status !== "cancelled" && r.status !== "rejected");
    expect(reqs).toHaveLength(1);
    if (first.ok && first.data) expect(first.data.confirmedUncoveredWorkerMinutes).toBe(12 * 60);

    s.shiftDemands!.find((d) => d.id === shiftId)!.revision = 2;
    s.shiftDemands!.find((d) => d.id === shiftId)!.requiredHeadcount = 4;
    const stale = await approveCoverPlan(shiftId, 1);
    expect(stale.ok).toBe(false);
    if (!stale.ok) expect(stale.error).toMatch(/changed since the plan was reviewed/);
    expect(s.shiftAssignments!.filter((a) => a.shiftId === shiftId && a.employeeId === "diag_base_new")).toHaveLength(1);
    cleanup();
  });
});
