import { beforeEach, describe, expect, it, vi } from "vitest";
import { createSyntheticPayRun } from "@/server/actions/workforce";
import { encodeSession } from "@/server/auth/session";
import { encodeUnlock } from "@/server/auth/passcode";
import { SESSION_COOKIE, UNLOCK_COOKIE } from "@/server/auth/cookie-name";
import { db } from "@/server/demo/store";
import type { DemoState } from "@/server/demo/state";
import type { Employee } from "@/lib/domain/workforce";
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

function signInMaya() {
  jar.set(
    SESSION_COOKIE,
    encodeSession({
      uid: "usr_maya",
      org: "org_northwind",
      exp: Math.floor(Date.now() / 1000) + 3600,
      at: Math.floor(Date.now() / 1000),
    }),
  );
  const member = state().members.find((m) => m.userId === "usr_maya" && m.orgId === "org_northwind")!;
  member.passcodeHash ??= "test-only-hash";
  member.passcodeUpdatedAt ??= "test-v1";
  jar.set(
    UNLOCK_COOKIE,
    encodeUnlock({ mid: member.id, v: member.passcodeUpdatedAt, exp: Math.floor(Date.now() / 1000) + 900 }),
  );
}

function ensureSalariedEmployee(): Employee {
  const s = state();
  s.employees ??= [];
  const id = "emp_salaried_fixture";
  const existing = s.employees.find((e) => e.id === id);
  if (existing) {
    existing.status = "active";
    existing.payArrangement = "salaried";
    existing.salaryCentsWeekly = 150_000;
    existing.hourlyRateCents = undefined;
    existing.employmentTypes = ["full_time"];
    return existing;
  }
  const at = new Date().toISOString();
  const emp: Employee = {
    id,
    orgId: "org_northwind",
    userId: "usr_salaried_fixture",
    fullName: "Salaried Office",
    email: "salaried.office@northwind.demo",
    workplaceIds: ["wp_main"],
    roleTitle: "Office Coordinator",
    skills: [],
    qualifications: [],
    employmentTypes: ["full_time"],
    payArrangement: "salaried",
    salaryCentsWeekly: 150_000,
    startDate: "2025-01-01",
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
  ensureSalariedEmployee();
});

describe("salaried payroll eligibility", () => {
  it("includes salaried employees without timesheets in a pay run", async () => {
    signInMaya();
    const emp = ensureSalariedEmployee();
    // Ensure no timesheets for this employee in the period.
    const s = state();
    s.timesheets = (s.timesheets ?? []).filter((t) => t.employeeId !== emp.id);

    const repo = getWorkforceRepo();
    const listSpy = vi.spyOn(repo, "listActiveEmployeesForPayroll");

    const prepared = await createSyntheticPayRun({
      periodStart: "2026-11-03",
      periodEnd: "2026-11-09",
      payDate: "2026-11-12",
      employeeIds: [emp.id],
    });
    expect(listSpy).toHaveBeenCalledWith("org_northwind");
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) {
      listSpy.mockRestore();
      return;
    }
    const run = (state().payRuns ?? []).find((r) => r.id === prepared.data!.payRunId);
    expect(run).toBeTruthy();
    const line = run!.linesByEmployee.find((l) => l.employeeId === emp.id);
    expect(line).toBeTruthy();
    expect(line!.grossCents).toBe(150_000);
    expect(run!.inputSnapshot.every((snap) => {
      const ts = (state().timesheets ?? []).find((t) => t.id === snap.timesheetId);
      return !ts || ts.employeeId !== emp.id;
    })).toBe(true);
    listSpy.mockRestore();
  });

  it("does not treat missing hourly rate alone as salaried", async () => {
    signInMaya();
    const s = state();
    const at = new Date().toISOString();
    const hourlyMissing: Employee = {
      id: "emp_hourly_missing_rate",
      orgId: "org_northwind",
      fullName: "Hourly No Rate",
      email: "hourly.norate@northwind.demo",
      workplaceIds: ["wp_main"],
      roleTitle: "Casual",
      skills: [],
      qualifications: [],
      employmentTypes: ["full_time"],
      // Explicitly hourly with no rate — must NOT be paid as salaried.
      payArrangement: "hourly",
      startDate: "2025-01-01",
      status: "active",
      leave: [],
      version: 1,
      createdAt: at,
      updatedAt: at,
    };
    s.employees = [...(s.employees ?? []).filter((e) => e.id !== hourlyMissing.id), hourlyMissing];
    s.timesheets = (s.timesheets ?? []).filter((t) => t.employeeId !== hourlyMissing.id);

    const prepared = await createSyntheticPayRun({
      periodStart: "2026-11-03",
      periodEnd: "2026-11-09",
      payDate: "2026-11-12",
      employeeIds: [hourlyMissing.id],
    });
    expect(prepared.ok).toBe(false);
    if (prepared.ok) return;
    expect(prepared.error).toMatch(/No payable employees|approved timesheet|payArrangement/i);
  });
});
