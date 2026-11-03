import { beforeEach, describe, expect, it, vi } from "vitest";
import { WORKPLACE_MANAGER_PERMISSIONS, ROLE_PERMISSIONS } from "@/lib/access/permissions";
import { notifyOrgMembers } from "@/server/services/audit";
import { seedOnboarding, syncTimesheetFromConfirmedAssignment, wf } from "@/server/services/workforce";
import { moveTeamMembers, updateTeamMemberCore } from "@/server/actions/workforce";
import { encodeSession } from "@/server/auth/session";
import { SESSION_COOKIE } from "@/server/auth/cookie-name";
import { db } from "@/server/demo/store";
import { builtInSetId, ensureBuiltInSets } from "@/server/demo/access-backfill";
import type { DemoState } from "@/server/demo/state";
import type { ShiftAssignment, ShiftDemand } from "@/lib/domain/workforce";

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

const state = () => db() as DemoState;
function signInAs(userId: string, orgId?: string) {
  jar.set(SESSION_COOKIE, encodeSession({ uid: userId, org: orgId, exp: Math.floor(Date.now() / 1000) + 3600, at: Math.floor(Date.now() / 1000) }));
}

beforeEach(() => {
  jar.clear();
});

describe("employee trust permissions", () => {
  it("owner/admin include edit, offboard and manage_access; workplace manager edits but does not offboard by default", () => {
    for (const p of ["employees:edit", "employees:offboard", "employees:manage_access"] as const) {
      expect(ROLE_PERMISSIONS.owner).toContain(p);
      expect(ROLE_PERMISSIONS.admin).toContain(p);
      expect(ROLE_PERMISSIONS.recruiter).not.toContain(p);
      expect(ROLE_PERMISSIONS.hiring_manager).not.toContain(p);
    }
    expect(WORKPLACE_MANAGER_PERMISSIONS).toContain("employees:edit");
    expect(WORKPLACE_MANAGER_PERMISSIONS).not.toContain("employees:offboard");
    expect(WORKPLACE_MANAGER_PERMISSIONS).not.toContain("employees:manage_access");
    expect(WORKPLACE_MANAGER_PERMISSIONS).not.toContain("roster:publish");
  });

  it("updateTeamMemberCore requires employees:edit", async () => {
    const s = state();
    const emp = s.employees!.find((e) => e.orgId === "org_northwind" && e.status === "active");
    expect(emp).toBeTruthy();

    signInAs("usr_priya", "org_northwind");
    const denied = await updateTeamMemberCore({ employeeId: emp!.id, firstName: "Nope" });
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.error).toMatch(/employees:edit/);

    signInAs("usr_maya", "org_northwind");
    const ok = await updateTeamMemberCore({ employeeId: emp!.id, firstName: emp!.fullName.split(" ")[0] ?? "Keep" });
    expect(ok.ok).toBe(true);
  });

  it("moveTeamMembers requires offboard for archive and manage_access for admins", async () => {
    const s = state();
    const emp = s.employees!.find((e) => e.orgId === "org_northwind" && e.status === "active" && e.teamAccess !== "admin");
    expect(emp).toBeTruthy();

    signInAs("usr_priya", "org_northwind");
    const deniedArchive = await moveTeamMembers({ employeeIds: [emp!.id], destination: "archived" });
    expect(deniedArchive.ok).toBe(false);
    if (!deniedArchive.ok) expect(deniedArchive.error).toMatch(/employees:offboard/);

    const deniedAdmin = await moveTeamMembers({ employeeIds: [emp!.id], destination: "admins" });
    expect(deniedAdmin.ok).toBe(false);
    if (!deniedAdmin.ok) expect(deniedAdmin.error).toMatch(/employees:manage_access/);

    signInAs("usr_maya", "org_northwind");
    const archived = await moveTeamMembers({ employeeIds: [emp!.id], destination: "archived" });
    expect(archived.ok).toBe(true);
    expect(s.employees!.find((e) => e.id === emp!.id)!.status).toBe("ended");

    // Restore for other tests
    const restored = await moveTeamMembers({ employeeIds: [emp!.id], destination: "users" });
    expect(restored.ok).toBe(true);
  });

  it("withdraws future confirmed assignments when archiving", async () => {
    const s = state();
    const emp = s.employees!.find((e) => e.orgId === "org_northwind" && e.status === "active")!;
    const futureStart = new Date(Date.now() + 7 * 86400_000).toISOString();
    const futureEnd = new Date(Date.now() + 7 * 86400_000 + 8 * 3600_000).toISOString();
    const pastStart = new Date(Date.now() - 7 * 86400_000).toISOString();
    const pastEnd = new Date(Date.now() - 7 * 86400_000 + 8 * 3600_000).toISOString();
    s.shiftAssignments ??= [];
    s.shiftAssignments.push(
      {
        id: "asn_future_confirmed",
        orgId: "org_northwind",
        shiftId: "shift_x",
        employeeId: emp.id,
        status: "confirmed",
        startsAt: futureStart,
        endsAt: futureEnd,
        version: 1,
        createdAt: pastStart,
        updatedAt: pastStart,
      },
      {
        id: "asn_past_confirmed",
        orgId: "org_northwind",
        shiftId: "shift_y",
        employeeId: emp.id,
        status: "confirmed",
        startsAt: pastStart,
        endsAt: pastEnd,
        version: 1,
        createdAt: pastStart,
        updatedAt: pastStart,
      },
    );

    signInAs("usr_maya", "org_northwind");
    const res = await moveTeamMembers({ employeeIds: [emp.id], destination: "archived" });
    expect(res.ok).toBe(true);
    expect(s.shiftAssignments.find((a) => a.id === "asn_future_confirmed")!.status).toBe("withdrawn");
    expect(s.shiftAssignments.find((a) => a.id === "asn_past_confirmed")!.status).toBe("confirmed");
    const audit = s.auditLogs.find((a) => a.targetId === emp.id && a.action === "employee.team_section_moved");
    expect(audit?.detail).toMatch(/confirmed/);

    await moveTeamMembers({ employeeIds: [emp.id], destination: "users" });
    s.shiftAssignments = s.shiftAssignments.filter((a) => a.id !== "asn_future_confirmed" && a.id !== "asn_past_confirmed");
  });
});

describe("syncTimesheetFromConfirmedAssignment status", () => {
  const baseShift = (over: Partial<ShiftDemand> = {}): ShiftDemand => ({
    id: "sh_trust",
    orgId: "org_northwind",
    workplaceId: "wp_northwind_sydney",
    workplaceLabel: "Sydney",
    roleTitle: "Retail",
    requiredSkills: [],
    preferredSkills: [],
    requiredQualifications: [],
    startsAt: new Date(Date.now() - 3600_000).toISOString(),
    endsAt: new Date(Date.now() - 600_000).toISOString(),
    timezone: "Australia/Sydney",
    requiredHeadcount: 1,
    breaks: [],
    status: "published",
    revision: 1,
    createdBy: "usr_maya",
    createdAt: "2026-01-01",
    updatedAt: "2026-01-01",
    ...over,
  });

  const baseAssignment = (over: Partial<ShiftAssignment> = {}): ShiftAssignment => ({
    id: "asn_trust",
    orgId: "org_northwind",
    shiftId: "sh_trust",
    employeeId: "emp_trust_ts",
    status: "confirmed",
    startsAt: new Date(Date.now() - 3600_000).toISOString(),
    endsAt: new Date(Date.now() - 600_000).toISOString(),
    version: 1,
    createdAt: "2026-01-01",
    updatedAt: "2026-01-01",
    ...over,
  });

  it("past assignment end → submitted without approvedBy; future → draft", () => {
    const s = wf(state());
    s.employees ??= [];
    s.employees.push({
      id: "emp_trust_ts",
      orgId: "org_northwind",
      fullName: "Trust TS",
      email: "trust.ts@example.demo",
      workplaceIds: [],
      roleTitle: "R",
      skills: [],
      qualifications: [],
      employmentTypes: ["casual"],
      startDate: "2026-01-01",
      status: "active",
      leave: [],
      version: 1,
      createdAt: "2026-01-01",
      updatedAt: "2026-01-01",
    });

    const past = syncTimesheetFromConfirmedAssignment(s, baseAssignment(), baseShift(), "usr_maya");
    expect(past?.status).toBe("submitted");
    expect(past?.approvedBy).toBeUndefined();

    const futureStarts = new Date(Date.now() + 86400_000).toISOString();
    const futureEnds = new Date(Date.now() + 86400_000 + 8 * 3600_000).toISOString();
    const future = syncTimesheetFromConfirmedAssignment(
      s,
      baseAssignment({ id: "asn_trust_future", startsAt: futureStarts, endsAt: futureEnds }),
      baseShift({ id: "sh_trust_future", startsAt: futureStarts, endsAt: futureEnds }),
      "usr_maya",
    );
    expect(future?.status).toBe("draft");
    expect(future?.approvedBy).toBeUndefined();

    s.timesheets = (s.timesheets ?? []).filter((t) => t.employeeId !== "emp_trust_ts");
    s.employees = s.employees.filter((e) => e.id !== "emp_trust_ts");
  });
});

describe("seedOnboarding idempotency", () => {
  it("does not duplicate task kinds or payroll profiles on repeat calls", () => {
    const s = wf(state());
    const emp = { id: "emp_seed_idem", orgId: "org_northwind" };
    seedOnboarding(s, emp, "first");
    const tasksOnce = (s.onboardingTasks ?? []).filter((t) => t.employeeId === emp.id);
    const profilesOnce = (s.payrollProfiles ?? []).filter((p) => p.employeeId === emp.id);
    expect(tasksOnce.length).toBeGreaterThan(0);
    expect(profilesOnce).toHaveLength(1);

    seedOnboarding(s, emp, "second");
    const tasksTwice = (s.onboardingTasks ?? []).filter((t) => t.employeeId === emp.id);
    const profilesTwice = (s.payrollProfiles ?? []).filter((p) => p.employeeId === emp.id);
    expect(tasksTwice).toHaveLength(tasksOnce.length);
    expect(new Set(tasksTwice.map((t) => t.kind)).size).toBe(tasksTwice.length);
    expect(profilesTwice).toHaveLength(1);

    s.onboardingTasks = (s.onboardingTasks ?? []).filter((t) => t.employeeId !== emp.id);
    s.payrollProfiles = (s.payrollProfiles ?? []).filter((p) => p.employeeId !== emp.id);
  });
});

describe("notifyOrgMembers permission filter", () => {
  it("sends full body to payroll:view members and redacted body to others", () => {
    const s = state();
    ensureBuiltInSets(s, "org_northwind");
    const before = s.notifications.length;

    // Ensure priya (hiring manager set) lacks payroll:view; maya is owner and has it.
    const priya = s.members.find((m) => m.userId === "usr_priya" && m.orgId === "org_northwind")!;
    expect(priya).toBeTruthy();
    const hmSet = s.permissionSets.find((p) => p.id === builtInSetId("org_northwind", "hiring_manager"));
    if (hmSet && !priya.permissionSetId) priya.permissionSetId = hmSet.id;

    notifyOrgMembers(
      "org_northwind",
      {
        kind: "payroll",
        section: "workplace",
        title: "Pay run prepared (demo)",
        body: "Period X · net $123.45 · not paid until a provider confirms payment",
        href: "/employer/payroll",
      },
      {
        requirePermission: "payroll:view",
        redactedBody: "Period X · pay run prepared · not paid until a provider confirms payment",
      },
    );

    const created = s.notifications.slice(0, s.notifications.length - before);
    const mayaNote = created.find((n) => n.userId === "usr_maya");
    const priyaNote = created.find((n) => n.userId === "usr_priya");
    expect(mayaNote?.body).toContain("$123.45");
    expect(priyaNote?.body).not.toContain("$");
    expect(priyaNote?.body).toMatch(/pay run prepared/);
  });
});
