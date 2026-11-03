import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  executeOffboardingCase,
  previewOffboardingCase,
  startOffboardingCase,
  updateOffboardingCase,
} from "@/server/actions/offboarding";
import {
  decideLeave,
  previewLeaveDecision,
  previewTeamMemberTermChanges,
  updateTeamMemberCore,
} from "@/server/actions/workforce";
import {
  compareWhatChangesFingerprint,
  STALE_WHAT_CHANGES_MESSAGE,
  fingerprintWhatChangesItems,
  previewLeaveDecisionChanges,
} from "@/lib/workforce/what-changes";
import { encodeSession } from "@/server/auth/session";
import { SESSION_COOKIE } from "@/server/auth/cookie-name";
import { db } from "@/server/demo/store";
import { __resetWorkforceRepoCacheForTests } from "@/server/db";
import type { DemoState } from "@/server/demo/state";
import type { Employee, LeaveRecord } from "@/lib/domain/workforce";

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

function ensureStaleBlockEmployee(): Employee {
  const s = state();
  s.employees ??= [];
  const existing = s.employees.find((e) => e.id === "emp_what_changes_stale");
  if (existing) {
    existing.status = "active";
    existing.endDate = undefined;
    existing.terminationReason = undefined;
    existing.roleTitle = "Stale Fixture";
    existing.workplaceIds = ["wp_main"];
    existing.employmentTypes = ["casual"];
    existing.leave = existing.leave.filter((l) => !l.id.startsWith("leave_stale"));
    return existing;
  }
  const at = new Date().toISOString();
  const emp: Employee = {
    id: "emp_what_changes_stale",
    orgId: "org_northwind",
    userId: "usr_what_changes_stale",
    fullName: "What Changes Fixture",
    email: "what.changes@northwind.demo",
    workplaceIds: ["wp_main"],
    roleTitle: "Stale Fixture",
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
  s.offboardingCases = (s.offboardingCases ?? []).filter((c) => c.employeeId !== "emp_what_changes_stale");
  ensureStaleBlockEmployee();
});

describe("compareWhatChangesFingerprint", () => {
  it("treats missing planned fingerprint as valid and blocks on drift", () => {
    const items = [{ category: "people" as const, label: "Alex" }];
    const fp = fingerprintWhatChangesItems(items);
    expect(compareWhatChangesFingerprint(undefined, { plannedFingerprint: fp, items }).stillValid).toBe(true);
    expect(compareWhatChangesFingerprint(fp, { plannedFingerprint: fp, items }).stillValid).toBe(true);
    const drift = compareWhatChangesFingerprint("wc_stale_1", { plannedFingerprint: fp, items });
    expect(drift.stillValid).toBe(false);
    expect(drift.diverged.length).toBeGreaterThan(0);
  });
});

describe("leave decide stale fingerprint block", () => {
  it("previewLeaveDecision reports drift and decideLeave refuses stale fingerprint", async () => {
    asMaya();
    const emp = ensureStaleBlockEmployee();
    const leave: LeaveRecord = {
      id: "leave_stale_fp_test",
      employeeId: emp.id,
      kind: "annual",
      startsAt: "2099-06-01T00:00:00.000Z",
      endsAt: "2099-06-02T00:00:00.000Z",
      status: "pending",
    };
    emp.leave = [...emp.leave.filter((l) => l.id !== leave.id), leave];

    const preview = await previewLeaveDecision(leave.id, true);
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;

    const driftCheck = await previewLeaveDecision(leave.id, true, "wc_not_real_0");
    expect(driftCheck.ok).toBe(true);
    if (!driftCheck.ok) return;
    expect(driftCheck.data!.whatChangesStillValid).toBe(false);
    expect(driftCheck.data!.whatChangesDiverged.length).toBeGreaterThan(0);

    const blocked = await decideLeave(leave.id, true, "wc_not_real_0");
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.error).toBe(STALE_WHAT_CHANGES_MESSAGE);
    expect(emp.leave.find((l) => l.id === leave.id)?.status).toBe("pending");

    const ok = await decideLeave(leave.id, true, preview.data!.whatChanges.plannedFingerprint);
    expect(ok.ok).toBe(true);
    expect(emp.leave.find((l) => l.id === leave.id)?.status).toBe("approved");
  });

  it("pure helper fingerprint changes when overlapping assignments appear", () => {
    const leave: LeaveRecord = {
      id: "leave_pure",
      employeeId: "emp_1",
      kind: "annual",
      startsAt: "2026-11-10T20:00:00.000Z",
      endsAt: "2026-11-11T08:00:00.000Z",
      status: "pending",
    };
    const employee = {
      id: "emp_1",
      orgId: "org_x",
      fullName: "Alex",
      email: "a@x",
      workplaceIds: [],
      roleTitle: "Barista",
      skills: [],
      qualifications: [],
      employmentTypes: ["casual" as const],
      startDate: "2026-01-01",
      status: "active" as const,
      leave: [],
      version: 1,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    };
    const base = previewLeaveDecisionChanges({
      orgId: "org_x",
      employee,
      leave,
      approve: true,
      assignments: [],
      shifts: [],
    });
    const withShift = previewLeaveDecisionChanges({
      orgId: "org_x",
      employee,
      leave,
      approve: true,
      assignments: [
        {
          id: "asn_1",
          orgId: "org_x",
          shiftId: "sh_a",
          employeeId: "emp_1",
          startsAt: "2026-11-10T22:00:00.000Z",
          endsAt: "2026-11-11T06:00:00.000Z",
          status: "confirmed",
          version: 1,
          createdAt: "2026-11-01T00:00:00.000Z",
          updatedAt: "2026-11-01T00:00:00.000Z",
        },
      ],
      shifts: [
        {
          id: "sh_a",
          orgId: "org_x",
          workplaceId: "wp",
          workplaceLabel: "Main",
          roleTitle: "Barista",
          requiredSkills: [],
          preferredSkills: [],
          requiredQualifications: [],
          startsAt: "2026-11-10T22:00:00.000Z",
          endsAt: "2026-11-11T06:00:00.000Z",
          timezone: "Australia/Sydney",
          requiredHeadcount: 1,
          breaks: [],
          status: "published",
          revision: 1,
          createdBy: "u",
          createdAt: "2026-11-01T00:00:00.000Z",
          updatedAt: "2026-11-01T00:00:00.000Z",
        },
      ],
    });
    expect(base.plannedFingerprint).not.toBe(withShift.plannedFingerprint);
    expect(compareWhatChangesFingerprint(base.plannedFingerprint, withShift).stillValid).toBe(false);
  });
});

describe("employment terms stale fingerprint block", () => {
  it("updateTeamMemberCore requires preview fingerprint for term fields and blocks drift", async () => {
    asMaya();
    const emp = ensureStaleBlockEmployee();
    const originalRole = emp.roleTitle;

    const noPreview = await updateTeamMemberCore({
      employeeId: emp.id,
      roleTitle: `${originalRole} Lead`,
    });
    expect(noPreview.ok).toBe(false);
    if (!noPreview.ok) expect(noPreview.error).toMatch(/Preview What changes/i);

    const preview = await previewTeamMemberTermChanges({
      employeeId: emp.id,
      roleTitle: `${originalRole} Lead`,
      workplaceIds: emp.workplaceIds,
      employmentType: (emp.employmentTypes[0] as "full_time" | "part_time" | "casual") ?? "casual",
    });
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;

    const stale = await updateTeamMemberCore({
      employeeId: emp.id,
      roleTitle: `${originalRole} Lead`,
      plannedFingerprint: "wc_stale_terms_0",
    });
    expect(stale.ok).toBe(false);
    if (!stale.ok) expect(stale.error).toBe(STALE_WHAT_CHANGES_MESSAGE);
    expect(emp.roleTitle).toBe(originalRole);

    const ok = await updateTeamMemberCore({
      employeeId: emp.id,
      roleTitle: `${originalRole} Lead`,
      plannedFingerprint: preview.data!.whatChanges.plannedFingerprint,
    });
    expect(ok.ok).toBe(true);
    expect(emp.roleTitle).toBe(`${originalRole} Lead`);
  });
});

describe("offboarding execute stale fingerprint block", () => {
  it("executeOffboardingCase blocks when planned fingerprint drifted", async () => {
    asMaya();
    const emp = ensureStaleBlockEmployee();
    const started = await startOffboardingCase({
      employeeId: emp.id,
      effectiveEndDate: new Date().toISOString().slice(0, 10),
    });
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
      const u = await updateOffboardingCase({
        caseId,
        effectiveEndDate: new Date().toISOString().slice(0, 10),
        ...patch,
      });
      expect(u.ok).toBe(true);
    }

    const preview = await previewOffboardingCase(caseId);
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;

    const blocked = await executeOffboardingCase(caseId, "wc_stale_offboard_0");
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.error).toBe(STALE_WHAT_CHANGES_MESSAGE);
    expect(emp.status).toBe("active");

    const ok = await executeOffboardingCase(caseId, preview.data!.whatChanges.plannedFingerprint);
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.data!.ended).toBe(true);
  });
});
