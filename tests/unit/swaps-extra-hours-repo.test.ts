import { beforeEach, describe, expect, it, vi } from "vitest";
import { encodeSession } from "@/server/auth/session";
import { SESSION_COOKIE } from "@/server/auth/cookie-name";
import { db } from "@/server/demo/store";
import type { DemoState } from "@/server/demo/state";
import { emptyAvailability } from "@/lib/domain/time";
import type { Employee, ShiftAssignment, ShiftDemand, ShiftSwapRequest } from "@/lib/domain/workforce";
import { __resetWorkforceRepoCacheForTests, getWorkforceRepo } from "@/server/db";
import {
  decideShiftSwap,
  requestShiftSwap,
  respondShiftSwap,
  withdrawShiftSwap,
} from "@/server/actions/schedule-ops";
import { decideExtraHours, requestExtraHours, withdrawExtraHours } from "@/server/actions/workforce";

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

const FIX = {
  fromUser: "usr_swap_from",
  toUser: "usr_swap_to",
  fromEmp: "emp_swap_from",
  toEmp: "emp_swap_to",
  shift: "shf_swap_repo",
  assignment: "asn_swap_repo",
};

function ensureUsers() {
  const s = state();
  const at = new Date().toISOString();
  for (const [id, email, name] of [
    [FIX.fromUser, "swap.from@northwind.demo", "Swap From"],
    [FIX.toUser, "swap.to@northwind.demo", "Swap To"],
  ] as const) {
    if (!s.users.some((u) => u.id === id)) {
      s.users.push({ id, email, name, createdAt: at, isDemo: true });
    }
  }
}

function ensureEmployees(): { from: Employee; to: Employee } {
  const s = state();
  s.employees ??= [];
  ensureUsers();
  const at = new Date().toISOString();
  const openAvailability = () => {
    const availability = emptyAvailability("Australia/Sydney");
    for (const day of Object.values(availability.days)) {
      day.status = "available";
      day.blocks = [{ start: 0, end: 1440 }];
    }
    return availability;
  };
  const upsert = (id: string, userId: string, fullName: string): Employee => {
    const existing = s.employees!.find((e) => e.id === id);
    if (existing) {
      existing.status = "active";
      existing.userId = userId;
      existing.workplaceIds = ["wp_main"];
      existing.rulesVerified = true;
      existing.maxWeeklyHours = 38;
      existing.availability = openAvailability();
      return existing;
    }
    const emp: Employee = {
      id,
      orgId: "org_northwind",
      userId,
      fullName,
      email: `${id}@northwind.demo`,
      workplaceIds: ["wp_main"],
      roleTitle: "Barista",
      skills: [],
      qualifications: [],
      employmentTypes: ["casual"],
      startDate: "2026-01-01",
      status: "active",
      leave: [],
      rulesVerified: true,
      maxWeeklyHours: 38,
      availability: openAvailability(),
      version: 1,
      createdAt: at,
      updatedAt: at,
    };
    s.employees!.unshift(emp);
    return emp;
  };
  return {
    from: upsert(FIX.fromEmp, FIX.fromUser, "Swap From"),
    to: upsert(FIX.toEmp, FIX.toUser, "Swap To"),
  };
}

function ensureLiveShift(): { shift: ShiftDemand; assignment: ShiftAssignment } {
  const s = state();
  s.shiftDemands ??= [];
  s.shiftAssignments ??= [];
  s.shiftSwapRequests ??= [];
  s.extraHoursRequests ??= [];
  const startsAt = new Date(Date.now() + 4 * 86400_000).toISOString();
  const endsAt = new Date(new Date(startsAt).getTime() + 8 * 3600_000).toISOString();
  const at = new Date().toISOString();
  let shift = s.shiftDemands.find((d) => d.id === FIX.shift);
  if (!shift) {
    shift = {
      id: FIX.shift,
      orgId: "org_northwind",
      workplaceId: "wp_main",
      workplaceLabel: "Pitt Street",
      roleTitle: "Barista",
      requiredSkills: [],
      preferredSkills: [],
      requiredQualifications: [],
      startsAt,
      endsAt,
      timezone: "Australia/Sydney",
      requiredHeadcount: 2,
      breaks: [],
      status: "published",
      revision: 1,
      createdBy: "usr_maya",
      createdAt: at,
      updatedAt: at,
    };
    s.shiftDemands.unshift(shift);
  } else {
    shift.startsAt = startsAt;
    shift.endsAt = endsAt;
    shift.status = "published";
  }
  let assignment = s.shiftAssignments.find((a) => a.id === FIX.assignment);
  if (!assignment) {
    assignment = {
      id: FIX.assignment,
      orgId: "org_northwind",
      shiftId: FIX.shift,
      employeeId: FIX.fromEmp,
      startsAt,
      endsAt,
      status: "confirmed",
      version: 1,
      createdAt: at,
      updatedAt: at,
    };
    s.shiftAssignments.unshift(assignment);
  } else {
    assignment.employeeId = FIX.fromEmp;
    assignment.status = "confirmed";
    assignment.startsAt = startsAt;
    assignment.endsAt = endsAt;
    assignment.version = 1;
  }
  return { shift, assignment };
}

beforeEach(() => {
  jar.clear();
  __resetWorkforceRepoCacheForTests();
  const s = state();
  s.shiftSwapRequests = (s.shiftSwapRequests ?? []).filter((r) => !r.id.startsWith("swp_repo_"));
  s.extraHoursRequests = (s.extraHoursRequests ?? []).filter((r) => !r.id.startsWith("xhr_repo_"));
  s.shiftAssignments = (s.shiftAssignments ?? []).filter((a) => !a.id.startsWith("asn_repo_cover"));
  ensureEmployees();
  ensureLiveShift();
});

describe("swaps via WorkforceRepo (demo)", () => {
  it("request → respond accept → manager approve (atomic withdraw + reassignment)", async () => {
    ensureEmployees();
    ensureLiveShift();
    signInAs(FIX.fromUser);
    const repo = getWorkforceRepo();
    const insertSpy = vi.spyOn(repo, "insertShiftSwapRequest");

    const reqRes = await requestShiftSwap({
      assignmentId: FIX.assignment,
      toEmployeeId: FIX.toEmp,
      clientRequestId: "swp_repo_flow",
    });
    expect(reqRes.ok).toBe(true);
    expect(insertSpy).toHaveBeenCalled();
    if (!reqRes.ok || !reqRes.data) return;

    signInAs(FIX.toUser);
    const accept = await respondShiftSwap(reqRes.data.swapId, "accept");
    expect(accept.ok).toBe(true);

    signInAs("usr_maya", "org_northwind");
    const commitSpy = vi.spyOn(repo, "commitShiftSwapApproval");
    const decide = await decideShiftSwap(reqRes.data.swapId, "approve");
    expect(decide.ok).toBe(true);
    expect(commitSpy).toHaveBeenCalled();

    const swap = await repo.getShiftSwapRequest("org_northwind", reqRes.data.swapId);
    expect(swap?.status).toBe("approved");
    const fromAsn = await repo.getShiftAssignment("org_northwind", FIX.assignment);
    expect(fromAsn?.status).toBe("withdrawn");
    expect(swap?.resultingAssignmentId).toBeTruthy();

    insertSpy.mockRestore();
    commitSpy.mockRestore();
  });

  it("manager reject + employee withdraw + idempotent approve retry", async () => {
    ensureEmployees();
    const { assignment } = ensureLiveShift();
    const repo = getWorkforceRepo();
    const at = new Date().toISOString();

    // Targeted swap already accepted — reject path.
    const rejectId = "swp_repo_reject";
    await repo.insertShiftSwapRequest({
      id: rejectId,
      orgId: "org_northwind",
      assignmentId: assignment.id,
      shiftId: FIX.shift,
      fromEmployeeId: FIX.fromEmp,
      toEmployeeId: FIX.toEmp,
      status: "accepted",
      fromAssignmentVersion: assignment.version,
      version: 1,
      createdAt: at,
      updatedAt: at,
    });
    signInAs("usr_maya", "org_northwind");
    expect((await decideShiftSwap(rejectId, "reject")).ok).toBe(true);
    expect((await repo.getShiftSwapRequest("org_northwind", rejectId))?.status).toBe("rejected");
    // Idempotent reject retry.
    expect((await decideShiftSwap(rejectId, "reject")).ok).toBe(true);

    // Withdraw path.
    assignment.status = "confirmed";
    assignment.version = 2;
    const withdrawId = "swp_repo_withdraw";
    await repo.insertShiftSwapRequest({
      id: withdrawId,
      orgId: "org_northwind",
      assignmentId: assignment.id,
      shiftId: FIX.shift,
      fromEmployeeId: FIX.fromEmp,
      status: "requested",
      fromAssignmentVersion: assignment.version,
      version: 1,
      createdAt: at,
      updatedAt: at,
    });
    signInAs(FIX.fromUser);
    expect((await withdrawShiftSwap(withdrawId)).ok).toBe(true);
    expect((await repo.getShiftSwapRequest("org_northwind", withdrawId))?.status).toBe("withdrawn");

    // Idempotent approve: already approved.
    const approvedId = "swp_repo_idempotent";
    const approved: ShiftSwapRequest = {
      id: approvedId,
      orgId: "org_northwind",
      assignmentId: assignment.id,
      shiftId: FIX.shift,
      fromEmployeeId: FIX.fromEmp,
      status: "approved",
      fromAssignmentVersion: assignment.version,
      version: 3,
      createdAt: at,
      updatedAt: at,
    };
    await repo.insertShiftSwapRequest(approved);
    assignment.status = "withdrawn";
    signInAs("usr_maya", "org_northwind");
    // Domain path: open status required — set accepted then approve twice via commit helper.
    const openId = "swp_repo_approve_twice";
    assignment.status = "confirmed";
    assignment.version = 5;
    await repo.insertShiftSwapRequest({
      id: openId,
      orgId: "org_northwind",
      assignmentId: assignment.id,
      shiftId: FIX.shift,
      fromEmployeeId: FIX.fromEmp,
      status: "requested",
      fromAssignmentVersion: 5,
      version: 1,
      createdAt: at,
      updatedAt: at,
    });
    expect((await decideShiftSwap(openId, "approve")).ok).toBe(true);
    expect((await decideShiftSwap(openId, "approve")).ok).toBe(true);
    expect((await repo.getShiftSwapRequest("org_northwind", openId))?.status).toBe("approved");
  });

  it("hiring manager without roster:edit cannot decide swaps", async () => {
    ensureEmployees();
    const { assignment } = ensureLiveShift();
    const repo = getWorkforceRepo();
    const at = new Date().toISOString();
    await repo.insertShiftSwapRequest({
      id: "swp_repo_authz",
      orgId: "org_northwind",
      assignmentId: assignment.id,
      shiftId: FIX.shift,
      fromEmployeeId: FIX.fromEmp,
      status: "requested",
      fromAssignmentVersion: assignment.version,
      version: 1,
      createdAt: at,
      updatedAt: at,
    });
    // Priya is hiring_manager in seed — no roster:edit.
    signInAs("usr_priya", "org_northwind");
    const res = await decideShiftSwap("swp_repo_authz", "approve");
    expect(res.ok).toBe(false);
  });
});

describe("extra hours via WorkforceRepo (demo)", () => {
  it("request → approve → withdraw paths + idempotent decide", async () => {
    ensureEmployees();
    ensureLiveShift();
    const repo = getWorkforceRepo();
    const insertSpy = vi.spyOn(repo, "insertExtraHoursRequest");

    signInAs(FIX.toUser);
    const created = await requestExtraHours(FIX.shift, "Happy to cover", "xhr_repo_flow");
    expect(created.ok).toBe(true);
    expect(insertSpy).toHaveBeenCalled();
    if (!created.ok || !created.data) return;

    // Idempotent insert retry with same client id.
    const again = await requestExtraHours(FIX.shift, "retry", "xhr_repo_flow");
    expect(again.ok).toBe(true);
    if (again.ok && again.data) expect(again.data.requestId).toBe(created.data.requestId);

    signInAs("usr_maya", "org_northwind");
    const commitSpy = vi.spyOn(repo, "commitExtraHoursDecision");
    expect((await decideExtraHours(created.data.requestId, true)).ok).toBe(true);
    expect(commitSpy).toHaveBeenCalled();
    // Idempotent approve retry.
    expect((await decideExtraHours(created.data.requestId, true)).ok).toBe(true);

    const loaded = await repo.getExtraHoursRequest("org_northwind", created.data.requestId);
    expect(loaded?.status).toBe("approved");

    // Withdraw uses a different employee (approve above may have assigned FIX.toEmp).
    signInAs(FIX.fromUser);
    const pending = await requestExtraHours(FIX.shift, "", "xhr_repo_withdraw");
    expect(pending.ok).toBe(true);
    if (!pending.ok || !pending.data) return;
    expect((await withdrawExtraHours(pending.data.requestId)).ok).toBe(true);
    expect((await repo.getExtraHoursRequest("org_northwind", pending.data.requestId))?.status).toBe("withdrawn");

    insertSpy.mockRestore();
    commitSpy.mockRestore();
  });

  it("deny closes pending request", async () => {
    ensureEmployees();
    ensureLiveShift();
    signInAs(FIX.fromUser);
    const created = await requestExtraHours(FIX.shift, "", "xhr_repo_deny");
    expect(created.ok).toBe(true);
    if (!created.ok || !created.data) return;
    signInAs("usr_maya", "org_northwind");
    expect((await decideExtraHours(created.data.requestId, false)).ok).toBe(true);
    const loaded = await getWorkforceRepo().getExtraHoursRequest("org_northwind", created.data.requestId);
    expect(loaded?.status).toBe("declined");
  });
});
