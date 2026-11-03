import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  executeOffboardingCase,
  startOffboardingCase,
  updateOffboardingCase,
} from "@/server/actions/offboarding";
import { encodeSession } from "@/server/auth/session";
import { SESSION_COOKIE } from "@/server/auth/cookie-name";
import { env } from "@/config/env";
import { __resetWorkforceRepoCacheForTests, getWorkforceRepo } from "@/server/db";
import { db } from "@/server/demo/store";
import type { DemoState } from "@/server/demo/state";
import type { Employee } from "@/lib/domain/workforce";
import {
  __processDueOffboardingJobsForTests,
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
  ensureTestEmployee();
  mutableEnv.OFFBOARDING_JOB_SECRET = "test-offboarding-secret";
  mutableEnv.CRON_SECRET = undefined;
  mutableEnv.NODE_ENV = "test";
});

describe("offboarding job secret", () => {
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

  it("API route accepts bearer secret", async () => {
    const res = await runOffboardingRoute(
      new Request("http://localhost/api/internal/offboarding/run", {
        method: "POST",
        headers: { Authorization: "Bearer test-offboarding-secret" },
      }),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ processed: expect.any(Number), succeeded: expect.any(Number) });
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

    // Reset for other tests
    job.status = "pending";
    job.attempts = 0;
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
});
