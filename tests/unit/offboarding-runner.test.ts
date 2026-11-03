import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  executeOffboardingCase,
  startOffboardingCase,
  updateOffboardingCase,
} from "@/server/actions/offboarding";
import { encodeSession } from "@/server/auth/session";
import { SESSION_COOKIE } from "@/server/auth/cookie-name";
import { env } from "@/config/env";
import { __resetWorkforceRepoCacheForTests, getJobsWorkforceRepo, getWorkforceRepo } from "@/server/db";
import { db } from "@/server/demo/store";
import type { DemoState } from "@/server/demo/state";
import type { Employee, ShiftAssignment } from "@/lib/domain/workforce";
import {
  __processDueOffboardingJobsForTests,
  OFFBOARDING_JOB_LEASE_MS,
  processDueOffboardingJobs,
  verifyOffboardingJobSecret,
} from "@/server/jobs/offboarding-runner";
import { POST as runOffboardingRoute } from "@/app/api/internal/offboarding/run/route";

const mutableEnv = env as {
  OFFBOARDING_JOB_SECRET?: string;
  CRON_SECRET?: string;
  NODE_ENV: string;
};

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
  const existing = s.employees.find((e) => e.id === "emp_runner_fixture");
  if (existing) {
    existing.status = "active";
    existing.endDate = undefined;
    existing.terminationReason = undefined;
    existing.userId = "usr_runner_fixture";
    return existing;
  }
  const at = new Date().toISOString();
  const emp: Employee = {
    id: "emp_runner_fixture",
    orgId: "org_northwind",
    userId: "usr_runner_fixture",
    fullName: "Runner Fixture",
    email: "runner.fixture@northwind.demo",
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
  return emp;
}

async function scheduleFutureCase(effectiveEndDate: string): Promise<{ caseId: string; employeeId: string }> {
  asMaya();
  const emp = ensureTestEmployee();
  const started = await startOffboardingCase({ employeeId: emp.id, effectiveEndDate });
  expect(started.ok).toBe(true);
  if (!started.ok) throw new Error("start failed");
  const caseId = started.data!.caseId;
  for (const key of [
    "effectiveEndDate",
    "reason",
    "futureShifts",
    "pendingRequests",
    "outstandingTime",
    "documents",
    "finalPayReview",
    "accessRevocation",
  ] as const) {
    await updateOffboardingCase({
      caseId,
      effectiveEndDate,
      reason: "contract_cessation",
      futureShiftsDisposition: "withdraw_future",
      pendingRequestsNote: "n",
      outstandingTimeNote: "n",
      documentsNote: "n",
      finalPayReviewNote: "n",
      accessRevocationConfirmed: true,
      retainOrgMembership: false,
      markStepDone: key,
    });
  }
  const scheduled = await executeOffboardingCase(caseId);
  expect(scheduled.ok && scheduled.data?.status === "scheduled").toBe(true);
  return { caseId, employeeId: emp.id };
}

beforeEach(() => {
  jar.clear();
  __resetWorkforceRepoCacheForTests();
  const s = state();
  s.offboardingCases = [];
  s.scheduledWorkforceJobs = [];
  s.shiftAssignments = (s.shiftAssignments ?? []).filter((a) => a.id !== "asg_runner_future");
  s.members = (s.members ?? []).filter((m) => m.userId !== "usr_runner_fixture");
  ensureTestEmployee();
  mutableEnv.OFFBOARDING_JOB_SECRET = "test-offboarding-secret";
  mutableEnv.CRON_SECRET = undefined;
  mutableEnv.NODE_ENV = "test";
});

describe("offboarding job secret (no browser cookies)", () => {
  it("rejects unauthenticated processDueOffboardingJobs", async () => {
    await expect(processDueOffboardingJobs({})).rejects.toThrow(/Unauthorized/);
    await expect(processDueOffboardingJobs({ secret: "wrong" })).rejects.toThrow(/Unauthorized/);
    expect(verifyOffboardingJobSecret(null)).toBe(false);
    expect(verifyOffboardingJobSecret("test-offboarding-secret")).toBe(true);
  });

  it("API route returns 401 without secret", async () => {
    const res = await runOffboardingRoute(new Request("http://localhost/api/internal/offboarding/run", { method: "POST" }));
    expect(res.status).toBe(401);
  });

  it("API route returns 401 with bad secret", async () => {
    const res = await runOffboardingRoute(
      new Request("http://localhost/api/internal/offboarding/run", {
        method: "POST",
        headers: { Authorization: "Bearer wrong-secret" },
      }),
    );
    expect(res.status).toBe(401);
  });

  it("API route accepts bearer secret and ignores client asOf body", async () => {
    const res = await runOffboardingRoute(
      new Request("http://localhost/api/internal/offboarding/run", {
        method: "POST",
        headers: {
          Authorization: "Bearer test-offboarding-secret",
          "content-type": "application/json",
        },
        body: JSON.stringify({ asOf: "2099-01-01T00:00:00.000Z", processingDate: "2099-01-01" }),
      }),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({
      ok: true,
      processed: expect.any(Number),
      succeeded: expect.any(Number),
      recovered: expect.any(Number),
    });
  });
});

describe("offboarding runner behaviour", () => {
  it("early date does not execute a scheduled case", async () => {
    const { caseId, employeeId } = await scheduleFutureCase("2099-08-01");
    const res = await __processDueOffboardingJobsForTests(new Date("2099-07-01T12:00:00.000Z"), "test-offboarding-secret");
    expect(res.succeeded).toBe(0);
    expect(state().employees!.find((e) => e.id === employeeId)!.status).toBe("active");
    const job = (state().scheduledWorkforceJobs ?? []).find((j) => j.payload.caseId === caseId);
    expect(job?.status).toBe("pending");
  });

  it("idempotent re-run after success does not double-apply", async () => {
    const { caseId, employeeId } = await scheduleFutureCase("2099-08-15");
    const first = await __processDueOffboardingJobsForTests(new Date("2099-08-16T12:00:00.000Z"), "test-offboarding-secret");
    expect(first.succeeded).toBeGreaterThanOrEqual(1);
    expect(state().employees!.find((e) => e.id === employeeId)!.status).toBe("ended");

    const second = await __processDueOffboardingJobsForTests(new Date("2099-08-16T12:00:00.000Z"), "test-offboarding-secret");
    expect(second.succeeded).toBe(0);
    expect(second.processed).toBe(0);
    const job = (state().scheduledWorkforceJobs ?? []).find((j) => j.payload.caseId === caseId);
    expect(job?.status).toBe("succeeded");

    const after = state().employees!.find((e) => e.id === employeeId)!;
    after.status = "active";
    after.endDate = undefined;
  });

  it("already-completed case marks job succeeded without re-ending", async () => {
    const { caseId, employeeId } = await scheduleFutureCase("2099-08-20");
    const asOf = new Date("2099-08-21T12:00:00.000Z");
    await __processDueOffboardingJobsForTests(asOf, "test-offboarding-secret");

    const job = (state().scheduledWorkforceJobs ?? []).find((j) => j.payload.caseId === caseId)!;
    job.status = "pending";
    job.attempts = 0;
    job.nextAttemptAt = undefined;
    job.leaseExpiresAt = undefined;
    job.updatedAt = new Date().toISOString();

    const emp = state().employees!.find((e) => e.id === employeeId)!;
    const versionBefore = emp.version;
    const again = await __processDueOffboardingJobsForTests(asOf, "test-offboarding-secret");
    expect(again.succeeded).toBe(1);
    expect(emp.version).toBe(versionBefore);
    expect(job.status).toBe("succeeded");
  });

  it("concurrent claim: only one worker wins", async () => {
    const { caseId } = await scheduleFutureCase("2099-09-01");
    const job = (state().scheduledWorkforceJobs ?? []).find((j) => j.payload.caseId === caseId)!;
    const repo = getWorkforceRepo();
    const asOf = new Date("2099-09-02T12:00:00.000Z");

    const [a, b] = await Promise.all([repo.claimScheduledJob(job.id, asOf), repo.claimScheduledJob(job.id, asOf)]);
    const winners = [a, b].filter(Boolean);
    expect(winners).toHaveLength(1);
    expect(winners[0]!.status).toBe("running");
    expect(winners[0]!.attempts).toBe(1);
    expect(winners[0]!.leaseExpiresAt).toBeTruthy();

    job.status = "pending";
    job.attempts = 0;
    job.leaseExpiresAt = undefined;
  });

  it("cancellation skips execution", async () => {
    const { caseId, employeeId } = await scheduleFutureCase("2099-10-01");
    const case_ = (state().offboardingCases ?? []).find((c) => c.id === caseId)!;
    case_.status = "cancelled";
    case_.updatedAt = new Date().toISOString();

    const res = await __processDueOffboardingJobsForTests(new Date("2099-10-02T12:00:00.000Z"), "test-offboarding-secret");
    expect(res.succeeded).toBe(0);
    expect(state().employees!.find((e) => e.id === employeeId)!.status).toBe("active");
    const job = (state().scheduledWorkforceJobs ?? []).find((j) => j.payload.caseId === caseId);
    expect(job?.status).toBe("cancelled");
  });

  it("crash after employee ended but before revoke: retry finishes access revocation", async () => {
    const { caseId, employeeId } = await scheduleFutureCase("2099-11-01");
    const s = state();
    const emp = s.employees!.find((e) => e.id === employeeId)!;
    s.members = [
      ...(s.members ?? []).filter((m) => !(m.orgId === "org_northwind" && m.userId === emp.userId)),
      {
        id: "mem_runner_fixture",
        orgId: "org_northwind",
        userId: emp.userId!,
        role: "recruiter",
        title: "Fixture",
        assignedJobIds: [],
        joinedAt: new Date().toISOString(),
      },
    ];
    const futureStart = new Date("2099-11-10T09:00:00.000Z").toISOString();
    const assignment: ShiftAssignment = {
      id: "asg_runner_future",
      orgId: "org_northwind",
      shiftId: "sh_runner_future",
      employeeId,
      startsAt: futureStart,
      endsAt: new Date("2099-11-10T17:00:00.000Z").toISOString(),
      status: "confirmed",
      version: 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    s.shiftAssignments = [...(s.shiftAssignments ?? []).filter((a) => a.id !== assignment.id), assignment];

    // Simulate crash: employment ended, but revoke/withdraw/case execute unfinished.
    emp.status = "ended";
    emp.endDate = "2099-11-01";
    emp.terminationReason = "contract_cessation";
    const case_ = (s.offboardingCases ?? []).find((c) => c.id === caseId)!;
    case_.status = "scheduled";
    case_.executionProgress = { endEmploymentDone: true };
    case_.accessRevocationResult = undefined;
    expect(s.members.some((m) => m.userId === emp.userId && m.orgId === "org_northwind")).toBe(true);

    const res = await __processDueOffboardingJobsForTests(new Date("2099-11-02T12:00:00.000Z"), "test-offboarding-secret");
    expect(res.succeeded).toBe(1);
    expect(emp.status).toBe("ended");
    expect(s.members.some((m) => m.userId === emp.userId && m.orgId === "org_northwind")).toBe(false);
    // Re-read case from store — prior `accessRevocationResult = undefined` assignment narrows the local binding.
    const executed = (s.offboardingCases ?? []).find((c) => c.id === caseId)!;
    expect(executed.status).toBe("executed");
    expect(executed.executionProgress?.revokeOrgMembershipDone).toBe(true);
    expect(executed.executionProgress?.withdrawFutureAssignmentsDone).toBe(true);
    expect(executed.executionProgress?.caseMarkedExecutedDone).toBe(true);
    expect(executed.accessRevocationResult?.membershipRevoked).toBe(true);
    expect(s.shiftAssignments!.find((a) => a.id === assignment.id)!.status).toBe("withdrawn");
    const job = (s.scheduledWorkforceJobs ?? []).find((j) => j.payload.caseId === caseId);
    expect(job?.status).toBe("succeeded");
  });

  it("recovers stuck running jobs past lease TTL back to pending", async () => {
    const { caseId, employeeId } = await scheduleFutureCase("2099-12-01");
    const job = (state().scheduledWorkforceJobs ?? []).find((j) => j.payload.caseId === caseId)!;
    const asOf = new Date("2099-12-02T12:00:00.000Z");

    // Simulate a crashed worker holding a stale lease.
    job.status = "running";
    job.attempts = 1;
    job.leaseExpiresAt = new Date(asOf.getTime() - 1_000).toISOString();
    job.lastError = undefined;

    const repo = getJobsWorkforceRepo();
    const recovered = await repo.recoverExpiredScheduledJobLeases("offboarding_execute", asOf, 0);
    expect(recovered).toBe(1);
    expect(job.status).toBe("pending");
    expect(job.leaseExpiresAt).toBeUndefined();
    expect(job.lastError).toMatch(/lease expiry/i);

    const res = await __processDueOffboardingJobsForTests(asOf, "test-offboarding-secret");
    expect(res.succeeded).toBe(1);
    expect(state().employees!.find((e) => e.id === employeeId)!.status).toBe("ended");
    expect(job.status).toBe("succeeded");
  });

  it("bounded retries set lastError and eventually fail", async () => {
    const { caseId } = await scheduleFutureCase("2099-12-15");
    const job = (state().scheduledWorkforceJobs ?? []).find((j) => j.payload.caseId === caseId)!;
    const repo = getJobsWorkforceRepo();
    const spy = vi.spyOn(repo, "getEmployee").mockRejectedValue(new Error("transient db blip"));

    for (let i = 0; i < 12; i++) {
      const current = (state().scheduledWorkforceJobs ?? []).find((j) => j.id === job.id)!;
      if (current.status === "failed") break;
      current.status = "pending";
      current.nextAttemptAt = undefined;
      current.leaseExpiresAt = undefined;
      await __processDueOffboardingJobsForTests(new Date("2099-12-16T12:00:00.000Z"), "test-offboarding-secret");
    }

    spy.mockRestore();
    const failed = (state().scheduledWorkforceJobs ?? []).find((j) => j.id === job.id)!;
    expect(failed.status).toBe("failed");
    expect(failed.lastError).toMatch(/transient db blip/i);
    expect(failed.attempts).toBeGreaterThanOrEqual(8);
  });

  it("claim sets lease within OFFBOARDING_JOB_LEASE_MS", async () => {
    const { caseId } = await scheduleFutureCase("2099-12-20");
    const job = (state().scheduledWorkforceJobs ?? []).find((j) => j.payload.caseId === caseId)!;
    const asOf = new Date("2099-12-21T12:00:00.000Z");
    const claimed = await getJobsWorkforceRepo().claimScheduledJob(job.id, asOf, OFFBOARDING_JOB_LEASE_MS);
    expect(claimed?.leaseExpiresAt).toBeTruthy();
    const leaseMs = new Date(claimed!.leaseExpiresAt!).getTime() - asOf.getTime();
    expect(leaseMs).toBe(OFFBOARDING_JOB_LEASE_MS);
  });
});
