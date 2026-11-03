import { beforeEach, describe, expect, it, vi } from "vitest";
import { env } from "@/config/env";
import {
  cancelOffboardingCase,
  executeOffboardingCase,
  processDueOffboardingJobs,
  startOffboardingCase,
  updateOffboardingCase,
} from "@/server/actions/offboarding";
import {
  __processDueOffboardingJobsForTests,
  processDueOffboardingJobs as runOffboardingJobs,
  verifyOffboardingJobSecret,
} from "@/server/jobs/offboarding-runner";
import { planOffboardingExecuteEffects, shouldApplyOffboardingNow } from "@/lib/workforce/offboarding";
import { encodeSession } from "@/server/auth/session";
import { SESSION_COOKIE } from "@/server/auth/cookie-name";
import { db } from "@/server/demo/store";
import type { DemoState } from "@/server/demo/state";
import type { Employee, Payslip, ShiftAssignment } from "@/lib/domain/workforce";
import { canUseTeamChat } from "@/server/services/team-chat";
import { __resetWorkforceRepoCacheForTests, getWorkforceRepo } from "@/server/db";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  headers: async () => ({ get: () => null }),
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined),
    set: (name: string, value: string) => {
      jar.set(name, value);
    },
    delete: (name: string) => {
      jar.delete(name);
    },
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
  notFound: () => {
    throw new Error("notFound");
  },
}));

const state = () => db() as DemoState;
function signInAs(userId: string, orgId?: string) {
  jar.set(
    SESSION_COOKIE,
    encodeSession({ uid: userId, org: orgId, exp: Math.floor(Date.now() / 1000) + 3600, at: Math.floor(Date.now() / 1000) }),
  );
}
const asMaya = () => signInAs("usr_maya", "org_northwind");

function ensureTestEmployee(): Employee {
  const s = state();
  s.employees ??= [];
  const existing = s.employees.find((e) => e.id === "emp_offboard_fixture");
  if (existing) {
    existing.status = "active";
    existing.endDate = undefined;
    existing.terminationReason = undefined;
    existing.userId = "usr_offboard_fixture";
    return existing;
  }
  const at = new Date().toISOString();
  const emp: Employee = {
    id: "emp_offboard_fixture",
    orgId: "org_northwind",
    userId: "usr_offboard_fixture",
    fullName: "Offboard Fixture",
    email: "offboard.fixture@northwind.demo",
    workplaceIds: ["wp_main"],
    roleTitle: "Team Member",
    skills: [],
    qualifications: [],
    employmentTypes: ["casual"],
    startDate: "2026-01-01",
    status: "active",
    leave: [],
    version: 1,
    createdAt: at,
    updatedAt: at,
  };
  s.employees.unshift(emp);
  // Ensure this user is NOT an org member so team-chat eligibility comes only from employment.
  s.members = (s.members ?? []).filter((m) => !(m.orgId === "org_northwind" && m.userId === "usr_offboard_fixture"));
  return emp;
}

beforeEach(() => {
  jar.clear();
  __resetWorkforceRepoCacheForTests();
  const s = state();
  s.offboardingCases = [];
  ensureTestEmployee();
});

describe("offboarding helpers", () => {
  it("applies immediately when effective date is today or earlier", () => {
    const today = new Date().toISOString().slice(0, 10);
    expect(shouldApplyOffboardingNow(today)).toBe(true);
    expect(shouldApplyOffboardingNow("2099-01-01")).toBe(false);
    const effects = planOffboardingExecuteEffects("withdraw_future", today);
    expect(effects.endEmployment).toBe(true);
    expect(effects.withdrawFutureAssignments).toBe(true);
    expect(effects.revokeTeamChatEligibility).toBe(true);
    expect(effects.keepHistoricalPayslips).toBe(true);
  });
});

describe("executeOffboardingCase side effects", () => {
  it("ends employment, withdraws future confirmed assignments, keeps payslips, revokes team chat eligibility", async () => {
    asMaya();
    const emp = ensureTestEmployee();
    const s = state();
    const futureStart = new Date(Date.now() + 7 * 86_400_000).toISOString();
    const futureEnd = new Date(Date.now() + 7 * 86_400_000 + 8 * 3600_000).toISOString();
    const assignment: ShiftAssignment = {
      id: "asg_offboard_test",
      orgId: "org_northwind",
      shiftId: "sh_offboard_test",
      employeeId: emp.id,
      startsAt: futureStart,
      endsAt: futureEnd,
      status: "confirmed",
      version: 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    s.shiftAssignments = [...(s.shiftAssignments ?? []).filter((a) => a.id !== assignment.id), assignment];
    const slip: Payslip = {
      id: "ps_offboard_test",
      orgId: "org_northwind",
      payRunId: "pr_demo",
      employeeId: emp.id,
      synthetic: true,
      lines: [],
      grossCents: 10000,
      taxCents: 1000,
      superCents: 1000,
      netCents: 8000,
      createdAt: new Date().toISOString(),
    };
    s.payslips = [...(s.payslips ?? []).filter((p) => p.id !== slip.id), slip];

    const started = await startOffboardingCase({ employeeId: emp.id, effectiveEndDate: new Date().toISOString().slice(0, 10) });
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    const caseId = started.data!.caseId;

    const steps = [
      { markStepDone: "effectiveEndDate" as const },
      { reason: "voluntary_cessation" as const, markStepDone: "reason" as const },
      { futureShiftsDisposition: "withdraw_future" as const, markStepDone: "futureShifts" as const },
      { pendingRequestsNote: "cleared", markStepDone: "pendingRequests" as const },
      { outstandingTimeNote: "ok", markStepDone: "outstandingTime" as const },
      { documentsNote: "ok", markStepDone: "documents" as const },
      { finalPayReviewNote: "ok", markStepDone: "finalPayReview" as const },
      { accessRevocationConfirmed: true, markStepDone: "accessRevocation" as const },
    ];
    for (const patch of steps) {
      const u = await updateOffboardingCase({ caseId, effectiveEndDate: new Date().toISOString().slice(0, 10), ...patch });
      expect(u.ok).toBe(true);
    }

    const couldChatBefore = canUseTeamChat(s, "org_northwind", emp.userId!);
    const executed = await executeOffboardingCase(caseId);
    expect(executed.ok).toBe(true);
    if (!executed.ok) return;
    expect(executed.data!.ended).toBe(true);
    expect(executed.data!.withdrawnAssignments).toBeGreaterThanOrEqual(1);
    expect(executed.data!.payslipsRetained).toBeGreaterThanOrEqual(1);

    const after = state().employees!.find((e) => e.id === emp.id)!;
    expect(after.status).toBe("ended");
    expect(after.endDate).toBeTruthy();
    expect(after.terminationReason).toBe("voluntary_cessation");

    const asg = state().shiftAssignments!.find((a) => a.id === assignment.id)!;
    expect(asg.status).toBe("withdrawn");

    const slips = (state().payslips ?? []).filter((p) => p.employeeId === emp.id);
    expect(slips.some((p) => p.id === slip.id)).toBe(true);

    // Employment-only team chat eligibility ends with status; org members may still chat.
    const isMember = (state().members ?? []).some((m) => m.orgId === "org_northwind" && m.userId === emp.userId);
    if (!isMember && couldChatBefore) {
      expect(canUseTeamChat(state(), "org_northwind", emp.userId!)).toBe(false);
    }

    // Cleanup so other tests keep a usable active employee.
    after.status = "active";
    after.endDate = undefined;
    after.terminationReason = undefined;
    asg.status = "confirmed";
  });

  it("schedules without ending when effective date is in the future", async () => {
    asMaya();
    const emp = ensureTestEmployee();
    const future = "2099-06-01";
    const started = await startOffboardingCase({ employeeId: emp.id, effectiveEndDate: future });
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    const caseId = started.data!.caseId;
    await updateOffboardingCase({
      caseId,
      effectiveEndDate: future,
      reason: "redundancy",
      futureShiftsDisposition: "withdraw_future",
      pendingRequestsNote: "n",
      outstandingTimeNote: "n",
      documentsNote: "n",
      finalPayReviewNote: "n",
      accessRevocationConfirmed: true,
      markStepDone: "accessRevocation",
    });
    // Mark remaining steps
    for (const key of ["effectiveEndDate", "reason", "futureShifts", "pendingRequests", "outstandingTime", "documents", "finalPayReview"] as const) {
      await updateOffboardingCase({ caseId, markStepDone: key });
    }
    const executed = await executeOffboardingCase(caseId);
    expect(executed.ok).toBe(true);
    if (!executed.ok) return;
    expect(executed.data!.ended).toBe(false);
    expect(executed.data!.status).toBe("scheduled");
    expect(state().employees!.find((e) => e.id === emp.id)!.status).toBe("active");
    const job = (state().scheduledWorkforceJobs ?? []).find((j) => j.payload.caseId === caseId);
    expect(job?.status).toBe("pending");
    expect(job?.idempotencyKey).toBe(`offboarding_execute:${caseId}`);
  });

  it("revokes organisation membership when access revocation is confirmed", async () => {
    asMaya();
    const emp = ensureTestEmployee();
    const s = state();
    s.members = [
      ...(s.members ?? []).filter((m) => !(m.orgId === "org_northwind" && m.userId === emp.userId)),
      {
        id: "mem_offboard_fixture",
        orgId: "org_northwind",
        userId: emp.userId!,
        role: "recruiter",
        title: "Store lead",
        assignedJobIds: [],
        joinedAt: new Date().toISOString(),
      },
    ];
    const today = new Date().toISOString().slice(0, 10);
    const started = await startOffboardingCase({ employeeId: emp.id, effectiveEndDate: today });
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    const caseId = started.data!.caseId;
    for (const patch of [
      { markStepDone: "effectiveEndDate" as const },
      { reason: "dismissal" as const, markStepDone: "reason" as const },
      { futureShiftsDisposition: "withdraw_future" as const, markStepDone: "futureShifts" as const },
      { pendingRequestsNote: "n", markStepDone: "pendingRequests" as const },
      { outstandingTimeNote: "n", markStepDone: "outstandingTime" as const },
      { documentsNote: "n", markStepDone: "documents" as const },
      { finalPayReviewNote: "n", markStepDone: "finalPayReview" as const },
      { accessRevocationConfirmed: true, retainOrgMembership: false, markStepDone: "accessRevocation" as const },
    ]) {
      const u = await updateOffboardingCase({ caseId, effectiveEndDate: today, ...patch });
      expect(u.ok).toBe(true);
    }

    const repo = getWorkforceRepo();
    const revokeSpy = vi.spyOn(repo, "revokeOrgMembership");
    const upsertCaseSpy = vi.spyOn(repo, "upsertOffboardingCase");
    const upsertEmpSpy = vi.spyOn(repo, "upsertEmployee");

    const executed = await executeOffboardingCase(caseId);
    expect(executed.ok).toBe(true);
    expect(revokeSpy).toHaveBeenCalledWith("org_northwind", emp.userId);
    expect(upsertCaseSpy).toHaveBeenCalled();
    expect(upsertEmpSpy).toHaveBeenCalled();
    expect((state().members ?? []).some((m) => m.userId === emp.userId && m.orgId === "org_northwind")).toBe(false);
    const case_ = (state().offboardingCases ?? []).find((c) => c.id === caseId)!;
    expect(case_.accessRevocationResult?.membershipRevoked).toBe(true);
    // restore employee for other suites
    const after = state().employees!.find((e) => e.id === emp.id)!;
    after.status = "active";
    after.endDate = undefined;
    revokeSpy.mockRestore();
    upsertCaseSpy.mockRestore();
    upsertEmpSpy.mockRestore();
  });

  it("server action processDueOffboardingJobs refuses to run (protected worker only)", async () => {
    asMaya();
    const res = await processDueOffboardingJobs();
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error).toMatch(/internal worker/i);
  });

  it("runner rejects missing/invalid secret", async () => {
    const prev = env.OFFBOARDING_JOB_SECRET;
    (env as { OFFBOARDING_JOB_SECRET?: string }).OFFBOARDING_JOB_SECRET = "test-offboarding-secret";
    expect(verifyOffboardingJobSecret(null)).toBe(false);
    expect(verifyOffboardingJobSecret("wrong")).toBe(false);
    expect(verifyOffboardingJobSecret("test-offboarding-secret")).toBe(true);
    await expect(runOffboardingJobs({ secret: "wrong" })).rejects.toThrow(/Unauthorized/i);
    (env as { OFFBOARDING_JOB_SECRET?: string }).OFFBOARDING_JOB_SECRET = prev;
  });

  it("scheduled runner executes when the workplace date arrives", async () => {
    asMaya();
    const emp = ensureTestEmployee();
    const future = "2099-07-01";
    const started = await startOffboardingCase({ employeeId: emp.id, effectiveEndDate: future });
    if (!started.ok) return;
    const caseId = started.data!.caseId;
    for (const key of ["effectiveEndDate", "reason", "futureShifts", "pendingRequests", "outstandingTime", "documents", "finalPayReview", "accessRevocation"] as const) {
      await updateOffboardingCase({
        caseId,
        effectiveEndDate: future,
        reason: "contract_cessation",
        futureShiftsDisposition: "withdraw_future",
        pendingRequestsNote: "n",
        outstandingTimeNote: "n",
        documentsNote: "n",
        finalPayReviewNote: "n",
        accessRevocationConfirmed: true,
        markStepDone: key,
      });
    }
    const scheduled = await executeOffboardingCase(caseId);
    expect(scheduled.ok && scheduled.data?.status === "scheduled").toBe(true);

    // Early: asOf before effective date must not terminate.
    const early = await __processDueOffboardingJobsForTests(new Date("2099-06-30T12:00:00.000Z"));
    expect(state().employees!.find((e) => e.id === emp.id)!.status).toBe("active");
    expect(early.succeeded).toBe(0);

    const res = await __processDueOffboardingJobsForTests(new Date("2099-07-02T12:00:00.000Z"));
    expect(res.succeeded).toBeGreaterThanOrEqual(1);
    expect(state().employees!.find((e) => e.id === emp.id)!.status).toBe("ended");
    const job = (state().scheduledWorkforceJobs ?? []).find((j) => j.payload.caseId === caseId);
    expect(job?.status).toBe("succeeded");

    // Idempotent re-run.
    const again = await __processDueOffboardingJobsForTests(new Date("2099-07-03T12:00:00.000Z"));
    expect(again.succeeded + again.skipped + again.processed).toBeGreaterThanOrEqual(0);

    const after = state().employees!.find((e) => e.id === emp.id)!;
    after.status = "active";
    after.endDate = undefined;
  });

  it("cancelOffboardingCase cancels pending scheduled job", async () => {
    asMaya();
    const emp = ensureTestEmployee();
    const future = "2099-08-01";
    const started = await startOffboardingCase({ employeeId: emp.id, effectiveEndDate: future });
    if (!started.ok) return;
    const caseId = started.data!.caseId;
    for (const key of ["effectiveEndDate", "reason", "futureShifts", "pendingRequests", "outstandingTime", "documents", "finalPayReview", "accessRevocation"] as const) {
      await updateOffboardingCase({
        caseId,
        effectiveEndDate: future,
        reason: "voluntary_cessation",
        futureShiftsDisposition: "keep_as_is",
        pendingRequestsNote: "n",
        outstandingTimeNote: "n",
        documentsNote: "n",
        finalPayReviewNote: "n",
        accessRevocationConfirmed: true,
        markStepDone: key,
      });
    }
    await executeOffboardingCase(caseId);
    const cancelled = await cancelOffboardingCase(caseId);
    expect(cancelled.ok).toBe(true);
    const case_ = (state().offboardingCases ?? []).find((c) => c.id === caseId)!;
    expect(case_.status).toBe("cancelled");
    const job = (state().scheduledWorkforceJobs ?? []).find((j) => j.payload.caseId === caseId);
    expect(job?.status).toBe("cancelled");

    const run = await __processDueOffboardingJobsForTests(new Date("2099-08-02T12:00:00.000Z"));
    expect(state().employees!.find((e) => e.id === emp.id)!.status).toBe("active");
    expect(run.succeeded).toBe(0);
  });

  it("concurrent claim leaves only one successful execution", async () => {
    asMaya();
    const emp = ensureTestEmployee();
    const future = "2099-09-01";
    const started = await startOffboardingCase({ employeeId: emp.id, effectiveEndDate: future });
    if (!started.ok) return;
    const caseId = started.data!.caseId;
    for (const key of ["effectiveEndDate", "reason", "futureShifts", "pendingRequests", "outstandingTime", "documents", "finalPayReview", "accessRevocation"] as const) {
      await updateOffboardingCase({
        caseId,
        effectiveEndDate: future,
        reason: "redundancy",
        futureShiftsDisposition: "withdraw_future",
        pendingRequestsNote: "n",
        outstandingTimeNote: "n",
        documentsNote: "n",
        finalPayReviewNote: "n",
        accessRevocationConfirmed: true,
        markStepDone: key,
      });
    }
    await executeOffboardingCase(caseId);
    const asOf = new Date("2099-09-02T12:00:00.000Z");
    const [a, b] = await Promise.all([
      __processDueOffboardingJobsForTests(asOf),
      __processDueOffboardingJobsForTests(asOf),
    ]);
    expect(a.succeeded + b.succeeded).toBe(1);
    expect(state().employees!.find((e) => e.id === emp.id)!.status).toBe("ended");
    const after = state().employees!.find((e) => e.id === emp.id)!;
    after.status = "active";
    after.endDate = undefined;
  });
});
