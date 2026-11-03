import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  executeOffboardingCase,
  startOffboardingCase,
  updateOffboardingCase,
} from "@/server/actions/offboarding";
import { planOffboardingExecuteEffects, shouldApplyOffboardingNow } from "@/lib/workforce/offboarding";
import { encodeSession } from "@/server/auth/session";
import { SESSION_COOKIE } from "@/server/auth/cookie-name";
import { db } from "@/server/demo/store";
import type { DemoState } from "@/server/demo/state";
import type { Employee, Payslip, ShiftAssignment } from "@/lib/domain/workforce";
import { canUseTeamChat } from "@/server/services/team-chat";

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
  });
});
