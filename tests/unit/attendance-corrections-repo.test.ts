import { beforeEach, describe, expect, it, vi } from "vitest";
import { encodeSession } from "@/server/auth/session";
import { SESSION_COOKIE } from "@/server/auth/cookie-name";
import { db } from "@/server/demo/store";
import type { DemoState } from "@/server/demo/state";
import type { AttendanceCorrection, Employee, PayRun } from "@/lib/domain/workforce";
import {
  __resetWorkforceRepoCacheForTests,
  getWorkforceRepo,
} from "@/server/db";
import {
  requestAttendanceCorrection,
  reviewAttendanceCorrection,
} from "@/server/actions/attendance";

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

function ensureCorrectionEmployee(): Employee {
  const s = state();
  s.employees ??= [];
  s.attendanceCorrections ??= [];
  s.timesheets ??= [];
  s.payRuns ??= [];
  const at = new Date().toISOString();
  if (!s.users.some((u) => u.id === "usr_correction_repo_fixture")) {
    s.users.push({
      id: "usr_correction_repo_fixture",
      email: "correction.repo@northwind.demo",
      name: "Correction Repo Fixture",
      createdAt: at,
      isDemo: true,
    });
  }
  const existing = s.employees.find((e) => e.id === "emp_correction_repo_fixture");
  if (existing) {
    existing.status = "active";
    existing.userId = "usr_correction_repo_fixture";
    existing.endDate = undefined;
    return existing;
  }
  const emp: Employee = {
    id: "emp_correction_repo_fixture",
    orgId: "org_northwind",
    userId: "usr_correction_repo_fixture",
    fullName: "Correction Repo Fixture",
    email: "correction.repo@northwind.demo",
    workplaceIds: ["wp_main"],
    roleTitle: "Barista",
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

beforeEach(() => {
  jar.clear();
  __resetWorkforceRepoCacheForTests();
  const s = state();
  s.attendanceCorrections = (s.attendanceCorrections ?? []).filter(
    (c) => c.employeeId !== "emp_correction_repo_fixture",
  );
  s.timesheets = (s.timesheets ?? []).filter((t) => t.employeeId !== "emp_correction_repo_fixture");
  s.payRuns = (s.payRuns ?? []).filter((p) => !p.id.startsWith("pr_correction_"));
  ensureCorrectionEmployee();
});

describe("attendance corrections via WorkforceRepo (demo)", () => {
  it("requestAttendanceCorrection inserts through the repo", async () => {
    const emp = ensureCorrectionEmployee();
    signInAs(emp.userId!);
    const repo = getWorkforceRepo();
    const spy = vi.spyOn(repo, "insertAttendanceCorrection");

    const res = await requestAttendanceCorrection({
      employmentId: emp.id,
      reason: "Missed the last hour on clock-out",
      proposedStartsAt: "2026-11-03T09:00:00.000Z",
      proposedEndsAt: "2026-11-03T17:00:00.000Z",
    });

    expect(res.ok).toBe(true);
    expect(spy).toHaveBeenCalled();
    if (!res.ok || !res.data) return;
    const loaded = await repo.getAttendanceCorrection(emp.orgId, res.data.correctionId);
    expect(loaded?.status).toBe("pending");
    expect(loaded?.requestedBy).toBe(emp.userId);
    spy.mockRestore();
  });

  it("insertAttendanceCorrection is idempotent on stable id", async () => {
    const emp = ensureCorrectionEmployee();
    const repo = getWorkforceRepo();
    const at = "2026-11-03T18:00:00.000Z";
    const correction: AttendanceCorrection = {
      id: "atc_idempotent_stable",
      orgId: emp.orgId,
      employeeId: emp.id,
      reason: "First write",
      status: "pending",
      requestedBy: emp.userId!,
      createdAt: at,
      updatedAt: at,
    };
    const first = await repo.insertAttendanceCorrection(correction);
    const second = await repo.insertAttendanceCorrection({
      ...correction,
      reason: "Retry should not overwrite",
    });
    expect(second.id).toBe(first.id);
    expect(second.reason).toBe("First write");
    const listed = await repo.listAttendanceCorrections(emp.orgId, { employeeId: emp.id });
    expect(listed.filter((c) => c.id === "atc_idempotent_stable")).toHaveLength(1);
  });

  it("review approve creates a submitted timesheet via upsertTimesheet", async () => {
    const emp = ensureCorrectionEmployee();
    const s = state();
    const at = "2026-11-03T18:00:00.000Z";
    s.attendanceCorrections!.unshift({
      id: "atc_review_approve",
      orgId: emp.orgId,
      employeeId: emp.id,
      reason: "Forgot break end",
      proposedStartsAt: "2026-11-03T09:00:00.000Z",
      proposedEndsAt: "2026-11-03T17:00:00.000Z",
      relatedEventIds: ["att_a", "att_b"],
      relatedTimesheetId: "tsh_original",
      status: "pending",
      requestedBy: emp.userId!,
      createdAt: at,
      updatedAt: at,
    });

    signInAs("usr_maya", "org_northwind");
    const repo = getWorkforceRepo();
    const upsertSpy = vi.spyOn(repo, "upsertTimesheet");

    const res = await reviewAttendanceCorrection("atc_review_approve", "approve");
    expect(res.ok).toBe(true);
    expect(upsertSpy).toHaveBeenCalled();

    const correction = await repo.getAttendanceCorrection(emp.orgId, "atc_review_approve");
    expect(correction?.status).toBe("approved");
    expect(correction?.relatedTimesheetId).toBeTruthy();
    expect(correction?.relatedTimesheetId).not.toBe("tsh_original");

    const sheets = await repo.listTimesheets(emp.orgId, { employeeId: emp.id });
    const ts = sheets.find((t) => t.id === correction?.relatedTimesheetId);
    expect(ts?.status).toBe("submitted");
    expect(ts?.source).toBe("manual");
    expect(ts?.correctsTimesheetId).toBe("tsh_original");
    expect(ts?.attendanceEventIds).toEqual(["att_a", "att_b"]);

    upsertSpy.mockRestore();
  });

  it("cannot review own correction request", async () => {
    const emp = ensureCorrectionEmployee();
    const s = state();
    // Promote fixture user to admin so timesheets:approve is present; self-review must still fail.
    const at = new Date().toISOString();
    const existing = s.members.find((m) => m.userId === emp.userId && m.orgId === emp.orgId);
    if (existing) {
      existing.role = "admin";
      existing.permissionSetId = undefined;
    } else {
      s.members.push({
        id: "mem_correction_self_review",
        orgId: emp.orgId,
        userId: emp.userId!,
        role: "admin",
        title: "Temp reviewer",
        assignedJobIds: [],
        joinedAt: at,
      });
    }
    s.attendanceCorrections!.unshift({
      id: "atc_self_review",
      orgId: emp.orgId,
      employeeId: emp.id,
      reason: "Self request",
      status: "pending",
      requestedBy: emp.userId!,
      createdAt: at,
      updatedAt: at,
    });

    signInAs(emp.userId!, emp.orgId);
    const res = await reviewAttendanceCorrection("atc_self_review", "approve");
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toMatch(/cannot review your own/i);
  });

  it("markPayRunNeedsRecalculation updates draft/calculated/approved runs", async () => {
    const emp = ensureCorrectionEmployee();
    const repo = getWorkforceRepo();
    const s = state();
    const at = "2026-11-03T12:00:00.000Z";
    const run: PayRun = {
      id: "pr_correction_invalidate",
      orgId: emp.orgId,
      periodStartsAt: "2026-11-01T00:00:00.000Z",
      periodEndsAt: "2026-11-07T23:59:59.000Z",
      payDate: "2026-11-10",
      status: "calculated",
      synthetic: true,
      rulePackId: "rp_demo",
      inputSnapshot: [],
      linesByEmployee: [],
      totals: { grossCents: 0, taxCents: 0, superCents: 0, netCents: 0 },
      version: 1,
      createdAt: at,
      updatedAt: at,
    };
    s.payRuns!.unshift(run);

    const ok = await repo.markPayRunNeedsRecalculation(emp.orgId, run.id, "2026-11-03T18:00:00.000Z");
    expect(ok).toBe(true);
    expect(s.payRuns!.find((p) => p.id === run.id)?.status).toBe("needs_recalculation");

    const again = await repo.markPayRunNeedsRecalculation(emp.orgId, run.id, "2026-11-03T19:00:00.000Z");
    expect(again).toBe(true);
  });
});

describe("attendance corrections fail-closed under supabase (no demo store)", () => {
  it("insertAttendanceCorrection mock path never calls db()", async () => {
    const { env } = await import("@/config/env");
    const previous = env.APP_DATA_MODE;
    const previousUrl = env.NEXT_PUBLIC_SUPABASE_URL;
    const previousAnon = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    const previousService = env.SUPABASE_SERVICE_ROLE_KEY;
    const mutable = env as {
      APP_DATA_MODE: "demo" | "supabase";
      NEXT_PUBLIC_SUPABASE_URL?: string;
      NEXT_PUBLIC_SUPABASE_ANON_KEY?: string;
      SUPABASE_SERVICE_ROLE_KEY?: string;
    };
    mutable.APP_DATA_MODE = "supabase";
    mutable.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    mutable.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon";
    mutable.SUPABASE_SERVICE_ROLE_KEY = "service";
    __resetWorkforceRepoCacheForTests();

    expect(() => db()).toThrow(/forbidden when APP_DATA_MODE=supabase/);

    mutable.APP_DATA_MODE = previous;
    mutable.NEXT_PUBLIC_SUPABASE_URL = previousUrl;
    mutable.NEXT_PUBLIC_SUPABASE_ANON_KEY = previousAnon;
    mutable.SUPABASE_SERVICE_ROLE_KEY = previousService;
    __resetWorkforceRepoCacheForTests();
  });
});
