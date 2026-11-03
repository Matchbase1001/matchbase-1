import { beforeEach, describe, expect, it, vi } from "vitest";
import { strictDatedCoverage, computeCoverage } from "@/lib/workforce/coverage";
import { buildCoverPlans } from "@/lib/workforce/planner";
import { generateAba, parseAba } from "@/lib/payroll/aba";
import { calculatePay, mulBps, SYNTHETIC_RULE_PACK } from "@/lib/payroll/calc";
import { emptyAvailability, hm } from "@/lib/domain/time";
import { zonedTimeToUtc } from "@/lib/workforce/intervals";
import { resolveEmployment } from "@/server/auth/employee";
import { db } from "@/server/demo/store";
import { approvePayRun, assignInternal, cancelPayRun, confirmAssignment, createSyntheticPayRun, createTimesheet, respondAssignment } from "@/server/actions/workforce";
import { encodeSession } from "@/server/auth/session";
import { encodeUnlock } from "@/server/auth/passcode";
import { SESSION_COOKIE, UNLOCK_COOKIE } from "@/server/auth/cookie-name";
import type { Employee, Timesheet } from "@/lib/domain/workforce";
import type { DemoState } from "@/server/demo/state";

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
vi.mock("next/navigation", () => ({
  redirect: (url: string) => { throw new Error(`redirect:${url}`); },
  notFound: () => { throw new Error("notFound"); },
}));

const TZ = "Australia/Sydney";
const state = () => db() as DemoState;

function signInAs(userId: string, orgId?: string) {
  jar.set(SESSION_COOKIE, encodeSession({ uid: userId, org: orgId, exp: Math.floor(Date.now() / 1000) + 3600, at: Math.floor(Date.now() / 1000) }));
}
function unlockFor(userId: string, orgId: string) {
  const member = state().members.find((m) => m.userId === userId && m.orgId === orgId)!;
  member.passcodeHash ??= "test-only-hash";
  member.passcodeUpdatedAt ??= "test-v1";
  jar.set(UNLOCK_COOKIE, encodeUnlock({ mid: member.id, v: member.passcodeUpdatedAt, exp: Math.floor(Date.now() / 1000) + 900 }));
  return member;
}

/* ------------------------------- pure logic ------------------------------- */

describe("strict dated coverage returns actual intersections", () => {
  const sat = (min: number) => zonedTimeToUtc("2026-10-24", min, TZ).toISOString();
  const shift = { startsAt: sat(hm(9)), endsAt: sat(hm(17)) };

  it("reports the exact covered interval for partial availability, never zero for real cover", () => {
    const av = emptyAvailability(TZ);
    av.days.sat = { status: "available", blocks: [{ start: hm(9), end: hm(13) }] };
    const cov = strictDatedCoverage(av, shift, TZ);
    expect(cov.status).toBe("partly_covers");
    expect(cov.coveredIntervals).toHaveLength(1);
    expect(cov.coveredIntervals[0]!.startsAt).toBe(sat(hm(9)));
    expect(cov.coveredIntervals[0]!.endsAt).toBe(sat(hm(13)));
    expect(cov.coveredMs).toBe(4 * 3600_000);
  });

  it("expired confirmations do not count; live confirmations override weekly patterns", () => {
    const av = emptyAvailability(TZ);
    av.days.sat = { status: "unavailable", blocks: [] };
    av.confirmations = [{ day: "sat", start: hm(9), end: hm(17), available: true, confirmedAt: "2026-10-01T00:00:00.000Z", expiresAt: "2026-10-02T00:00:00.000Z" }];
    const expired = strictDatedCoverage(av, shift, TZ);
    expect(expired.coveredMs).toBe(0);
    av.confirmations = [{ day: "sat", start: hm(9), end: hm(17), available: true, confirmedAt: "2026-10-01T00:00:00.000Z", expiresAt: "2027-01-01T00:00:00.000Z" }];
    expect(strictDatedCoverage(av, shift, TZ).status).toBe("fully_covers");
    av.confirmations = [{ day: "sat", start: hm(9), end: hm(17), available: false, confirmedAt: "2026-10-01T00:00:00.000Z" }];
    expect(strictDatedCoverage(av, shift, TZ).status).toBe("unavailable");
  });

  it("splits overnight shifts at true local midnights across DST", () => {
    // AEDT starts Sun 2026-10-04 (clocks forward). Sat 22:00 → Sun 06:00 shift.
    const overnight = { startsAt: zonedTimeToUtc("2026-10-03", hm(22), TZ).toISOString(), endsAt: zonedTimeToUtc("2026-10-04", hm(6), TZ).toISOString() };
    const av = emptyAvailability(TZ);
    av.days.sat = { status: "available", blocks: [{ start: hm(22), end: 1440 }] };
    av.days.sun = { status: "available", blocks: [{ start: 0, end: hm(6) }] };
    const cov = strictDatedCoverage(av, overnight, TZ);
    expect(cov.status).toBe("fully_covers");
    // Wall-clock 8h but only 7 elapsed hours across the spring-forward gap.
    expect(cov.coveredMs).toBe(7 * 3600_000);
  });
});

describe("cover planner", () => {
  const d = (h1: number, h2: number) => ({ startsAt: `2026-10-24T${String(h1).padStart(2, "0")}:00:00.000Z`, endsAt: `2026-10-24T${String(h2).padStart(2, "0")}:00:00.000Z` });
  it("combines complementary people without double-counting and explains why", () => {
    const { best } = buildCoverPlans(
      [{ ...d(9, 17), required: 1 }],
      [
        { id: "a", name: "Morning", kind: "internal", status: "eligible_partial", coveredIntervals: [d(9, 13)] },
        { id: "b", name: "Afternoon", kind: "candidate", status: "eligible_partial", coveredIntervals: [d(13, 17)] },
        { id: "c", name: "Overlap", kind: "candidate", status: "eligible_partial", coveredIntervals: [d(9, 13)] },
      ],
    );
    expect(best.coveredWorkerMinutes).toBe(480);
    expect(best.remainingWorkerMinutes).toBe(0);
    expect(best.why).toContain("complement");
    const totalContributed = best.contributions.reduce((a, c) => a + c.minutes, 0);
    expect(totalContributed).toBe(480); // no double-counted hour
  });

  it("acceptance scenario: 3 needed 09–17, one full + one 09–13 = 12 uncovered worker-hours", () => {
    const { gaps, uncoveredWorkerMinutes } = computeCoverage(
      { startsAt: d(9, 17).startsAt, endsAt: d(9, 17).endsAt, requiredHeadcount: 3 },
      [
        { employeeId: "full", ...d(9, 17) },
        { employeeId: "part", ...d(9, 13) },
      ],
    );
    expect(gaps.map((g) => g.missing)).toEqual([1, 2]);
    expect(uncoveredWorkerMinutes).toBe(12 * 60);
  });
});

describe("ABA totals and independent parser", () => {
  const cfg = { bankAbbreviation: "WBC", userName: "Demo Employer", userId: "123456", description: "PAYROLL", processingDate: "2026-10-30", traceBsb: "062000", traceAccount: "12345678" };
  const payment = { bsb: "062123", accountNumber: "87654321", accountTitle: "A Nguyen", amountCents: 23_800, lodgementReference: "PAY 2026-10-30", remitterName: "Demo Employer" };

  it("self-balances: credits, one balancing debit, net zero, parser agrees", () => {
    const { content, recordCount } = generateAba([payment, { ...payment, amountCents: 10_000 }], cfg);
    const parsed = parseAba(content);
    expect(parsed.creditTotalCents).toBe(33_800);
    expect(parsed.debitTotalCents).toBe(33_800);
    expect(parsed.netTotalCents).toBe(0);
    expect(recordCount).toBe(3); // 2 credits + balancing debit
    expect(parsed.details.filter((x) => x.txnCode === "13")).toHaveLength(1);
  });

  it("parser rejects a tampered trailer", () => {
    const { content } = generateAba([payment], cfg);
    const lines = content.split("\r\n");
    lines[lines.length - 2] = lines[lines.length - 2]!.replace("0000023800", "0000099999");
    expect(() => parseAba(lines.join("\r\n"))).toThrow(/does not match/);
  });
});

describe("synthetic calculator", () => {
  const sat = (min: number) => zonedTimeToUtc("2026-10-24", min, TZ).toISOString();
  it("uses the employee's reviewed rate, not one shared invented rate", () => {
    const entry = [{ startsAt: sat(hm(9)), endsAt: sat(hm(17)), unpaidBreakMinutes: 60, timezone: TZ }];
    const standard = calculatePay(entry, SYNTHETIC_RULE_PACK);
    const senior = calculatePay(entry, SYNTHETIC_RULE_PACK, 4000);
    expect(standard.grossCents).toBe(28_000); // 7h × $32 × 1.25
    expect(senior.grossCents).toBe(35_000); // 7h × $40 × 1.25
  });
  it("mulBps is exact integer arithmetic", () => {
    expect(mulBps(101, 1500)).toBe(15);
    expect(mulBps(10_001, 12_500)).toBe(12_501);
    expect(() => mulBps(1.5, 100)).toThrow();
  });
});

describe("employee context", () => {
  const emp = (id: string, userId: string): Employee => ({
    id, orgId: "org_x", userId, fullName: id, email: "", workplaceIds: [], roleTitle: "R", skills: [], qualifications: [],
    employmentTypes: ["casual"], startDate: "2026-01-01", status: "active", leave: [], version: 1, createdAt: "2026-01-01", updatedAt: "2026-01-01",
  });
  it("never picks the first of multiple employments implicitly; explicit selection is scoped to the user", () => {
    const s = { employees: [emp("e1", "u1"), emp("e2", "u1"), emp("e3", "u2")] } as unknown as DemoState;
    expect(resolveEmployment(s, "u1", undefined)).toBeNull();
    expect(resolveEmployment(s, "u1", undefined, "e2")?.id).toBe("e2");
    expect(resolveEmployment(s, "u1", undefined, "e3")).toBeNull(); // someone else's employment
    expect(resolveEmployment({ employees: [emp("e1", "u1")] } as unknown as DemoState, "u1", undefined)?.id).toBe("e1");
  });
});

/* ------------------------------ server actions ----------------------------- */

describe("workforce action invariants", () => {
  beforeEach(() => { jar.clear(); });

  it("a manager in one organisation cannot create time for an employee of another", async () => {
    const s = state();
    s.employees!.push({ id: "inv_emp_other", orgId: "org_kestrel", fullName: "Other Org Person", email: "", workplaceIds: [], roleTitle: "R", skills: [], qualifications: [], employmentTypes: ["casual"], startDate: "2026-01-01", status: "active", leave: [], version: 1, createdAt: "2026-01-01", updatedAt: "2026-01-01" });
    signInAs("usr_maya", "org_northwind");
    const res = await createTimesheet({ employeeId: "inv_emp_other", startsAt: "2026-10-26T09:00:00.000Z", endsAt: "2026-10-26T17:00:00.000Z" });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toMatch(/different organisation/);
    s.employees = s.employees!.filter((e) => e.id !== "inv_emp_other");
  });

  it("proposal → acceptance → confirmation: proposals never reduce the gap, partial cover confirms only its interval", async () => {
    const s = state();
    const candidateUser = s.users.find((u) => u.candidateId);
    expect(candidateUser).toBeTruthy();
    const empId = "inv_emp_partial";
    const shiftId = "inv_shift_partial";
    s.employees!.push({ id: empId, orgId: "org_northwind", userId: candidateUser!.id, candidateId: candidateUser!.candidateId, fullName: "Partial Cover", email: "", workplaceIds: ["wp_northwind_sydney"], roleTitle: "Retail Team Member", skills: ["Customer service"], qualifications: [], employmentTypes: ["casual"], startDate: "2026-01-01", status: "active", availability: (() => { const av = emptyAvailability(TZ); av.days.sat = { status: "available", blocks: [{ start: hm(9), end: hm(13) }] }; return av; })(), leave: [], maxWeeklyHours: 38, rulesVerified: true, version: 1, createdAt: "2026-01-01", updatedAt: "2026-01-01" });
    s.shiftDemands!.push({ id: shiftId, orgId: "org_northwind", workplaceId: "wp_northwind_sydney", workplaceLabel: "Sydney CBD", roleTitle: "Retail Team Member", requiredSkills: ["Customer service"], preferredSkills: [], requiredQualifications: [], startsAt: zonedTimeToUtc("2026-10-24", hm(9), TZ).toISOString(), endsAt: zonedTimeToUtc("2026-10-24", hm(17), TZ).toISOString(), timezone: TZ, requiredHeadcount: 1, breaks: [], status: "published", revision: 1, createdBy: "usr_maya", createdAt: "2026-01-01", updatedAt: "2026-01-01" });

    signInAs("usr_maya", "org_northwind");
    const proposed = await assignInternal(shiftId, empId);
    expect(proposed.ok).toBe(true);
    const assignment = s.shiftAssignments!.find((a) => a.shiftId === shiftId && a.employeeId === empId)!;
    expect(assignment.status).toBe("proposed");
    expect(assignment.endsAt).toBe(zonedTimeToUtc("2026-10-24", hm(13), TZ).toISOString()); // actual covered interval only

    // Manager cannot confirm before the employee accepts.
    const early = await confirmAssignment(assignment.id, assignment.version);
    expect(early.ok).toBe(false);

    signInAs(candidateUser!.id);
    const accepted = await respondAssignment(assignment.id, true);
    expect(accepted.ok).toBe(true);
    expect(s.shiftAssignments!.find((a) => a.id === assignment.id)!.status).toBe("accepted");

    signInAs("usr_maya", "org_northwind");
    const confirmed = await confirmAssignment(assignment.id, s.shiftAssignments!.find((a) => a.id === assignment.id)!.version);
    expect(confirmed.ok).toBe(true);
    expect(s.shiftAssignments!.find((a) => a.id === assignment.id)!.status).toBe("confirmed");

    // Confirmed roster hours prefill a timesheet — past end → submitted (not auto-approved); never approvedBy on confirm.
    const fromRoster = s.timesheets!.find((t) => t.assignmentId === assignment.id && t.source === "roster");
    expect(fromRoster).toBeTruthy();
    const expectedStatus = new Date(assignment.endsAt).getTime() <= Date.now() ? "submitted" : "draft";
    expect(fromRoster!.status).toBe(expectedStatus);
    expect(fromRoster!.approvedBy).toBeUndefined();
    expect(fromRoster!.employeeId).toBe(empId);
    expect(fromRoster!.startsAt).toBe(assignment.startsAt);
    expect(fromRoster!.endsAt).toBe(assignment.endsAt);
    expect(fromRoster!.unrostered).toBe(false);

    // Manual re-entry of the same hours is blocked while the roster sheet is live.
    signInAs(candidateUser!.id);
    const dupe = await createTimesheet({
      employeeId: empId,
      startsAt: assignment.startsAt,
      endsAt: assignment.endsAt,
    });
    expect(dupe.ok).toBe(false);

    s.employees = s.employees!.filter((e) => e.id !== empId);
    s.shiftDemands = s.shiftDemands!.filter((x) => x.id !== shiftId);
    s.shiftAssignments = s.shiftAssignments!.filter((a) => a.id !== assignment.id);
    s.timesheets = s.timesheets!.filter((t) => t.id !== fromRoster!.id);
  });

  it("pay run reserves instead of consuming; cancel releases; a different approver finalises and only then consumes", async () => {
    const s = state();
    const empId = "inv_emp_pay";
    s.employees!.push({ id: empId, orgId: "org_northwind", fullName: "Pay Person", email: "", workplaceIds: [], roleTitle: "R", skills: [], qualifications: [], employmentTypes: ["casual"], startDate: "2026-01-01", hourlyRateCents: 3200, status: "active", leave: [], version: 1, createdAt: "2026-01-01", updatedAt: "2026-01-01" });
    const mkSheet = (id: string): Timesheet => ({ id, orgId: "org_northwind", employeeId: empId, workplaceLabel: "Sydney CBD", roleTitle: "R", timezone: TZ, startsAt: zonedTimeToUtc("2026-10-24", hm(9), TZ).toISOString(), endsAt: zonedTimeToUtc("2026-10-24", hm(17), TZ).toISOString(), breaks: [], unpaidBreakMinutes: 60, status: "approved", revision: 1, submittedBy: "usr_maya", version: 1, createdAt: "2026-01-01", updatedAt: "2026-01-01" });
    s.timesheets!.push(mkSheet("inv_ts_1"));

    signInAs("usr_maya", "org_northwind");
    unlockFor("usr_maya", "org_northwind");
    const prepared = await createSyntheticPayRun({ periodStart: "2026-10-24", periodEnd: "2026-10-24", payDate: "2026-10-30" });
    expect(prepared.ok).toBe(true);
    const sheet1 = () => s.timesheets!.find((t) => t.id === "inv_ts_1")!;
    expect(sheet1().reservedByPayRunId).toBeTruthy();
    expect(sheet1().consumedByPayRunId).toBeUndefined();

    // Creator cannot approve their own run.
    const selfApprove = await approvePayRun(sheet1().reservedByPayRunId!);
    expect(selfApprove.ok).toBe(false);

    // Cancel releases the reservation.
    const cancelled = await cancelPayRun(sheet1().reservedByPayRunId!);
    expect(cancelled.ok).toBe(true);
    expect(sheet1().reservedByPayRunId).toBeUndefined();

    // Prepare again; change an input; approval must refuse stale numbers.
    const prepared2 = await createSyntheticPayRun({ periodStart: "2026-10-24", periodEnd: "2026-10-24", payDate: "2026-10-30" });
    expect(prepared2.ok).toBe(true);
    const runId2 = sheet1().reservedByPayRunId!;
    sheet1().revision = 99; // simulate a corrected timesheet
    // A second, separately authorised approver (admin) — the seeded recruiter/
    // hiring-manager roles correctly lack payroll:approve.
    if (!s.users.some((u) => u.id === "usr_inv_approver")) {
      s.users.push({ id: "usr_inv_approver", email: "approver@test.demo", name: "Second Approver", createdAt: "2026-01-01", isDemo: false });
      s.members.push({ id: "mem_inv_approver", orgId: "org_northwind", userId: "usr_inv_approver", role: "admin", status: "active", createdAt: "2026-01-01" } as never);
    }
    const other = s.members.find((m) => m.userId === "usr_inv_approver")!;
    signInAs(other.userId, "org_northwind");
    unlockFor(other.userId, "org_northwind");
    const stale = await approvePayRun(runId2);
    expect(stale.ok).toBe(false);
    expect(s.payRuns!.find((p) => p.id === runId2)!.status).toBe("needs_recalculation");
    expect(sheet1().consumedByPayRunId).toBeUndefined();

    // Restore the input, recalculate path: cancel + fresh prepare, then finalise.
    sheet1().revision = 1;
    await cancelPayRun(runId2);
    signInAs("usr_maya", "org_northwind");
    unlockFor("usr_maya", "org_northwind");
    sheet1().reservedByPayRunId = undefined;
    const prepared3 = await createSyntheticPayRun({ periodStart: "2026-10-24", periodEnd: "2026-10-24", payDate: "2026-10-30" });
    expect(prepared3.ok).toBe(true);
    const runId3 = sheet1().reservedByPayRunId!;
    signInAs(other.userId, "org_northwind");
    unlockFor(other.userId, "org_northwind");
    const finalised = await approvePayRun(runId3);
    expect(finalised.ok).toBe(true);
    expect(sheet1().consumedByPayRunId).toBe(runId3);
    expect(s.payRuns!.find((p) => p.id === runId3)!.status).toBe("finalised");

    s.employees = s.employees!.filter((e) => e.id !== empId);
    s.timesheets = s.timesheets!.filter((t) => t.id !== "inv_ts_1");
    s.payRuns = s.payRuns!.filter((p) => ![runId2, runId3].includes(p.id));
    s.payslips = (s.payslips ?? []).filter((p) => p.employeeId !== empId);
  });
});
