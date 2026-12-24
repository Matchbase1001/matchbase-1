import { beforeEach, describe, expect, it, vi } from "vitest";
import { encodeSession } from "@/server/auth/session";
import { SESSION_COOKIE } from "@/server/auth/cookie-name";
import type { Employee, ShiftAssignment, ShiftDemand } from "@/lib/domain/workforce";
import { db } from "@/server/demo/store";
import type { DemoState } from "@/server/demo/state";
import { addDaysToDate, zonedParts, zonedTimeToUtc } from "@/lib/workforce/intervals";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  headers: async () => ({ get: () => null }),
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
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

const { cancelMyShift, declineAcceptedAssignment, listPickupShifts, pickUpShift, myUpcomingShifts } = await import("@/server/actions/workforce");

const ORG = "org_northwind";
const WP = "wp_northwind_sydney";
const TZ = "Australia/Sydney";
const state = () => db() as DemoState;
const signInAs = (uid: string, org?: string) =>
  jar.set(SESSION_COOKIE, encodeSession({ uid, org, exp: Math.floor(Date.now() / 1000) + 3600, at: Math.floor(Date.now() / 1000) }));

// A week two weeks ahead, so nothing here is within 24 hours.
const today = zonedParts(new Date().toISOString(), TZ);
const monday = addDaysToDate(today.date, 14 - today.weekday);
const at = (dayOffset: number, hour: number) => zonedTimeToUtc(addDaysToDate(monday, dayOffset), hour * 60, TZ).toISOString();

function person(id: string, userId: string, extra: Partial<Employee> = {}): Employee {
  return {
    id,
    orgId: ORG,
    userId,
    fullName: id,
    email: `${id}@example.test`,
    workplaceIds: [WP],
    roleTitle: "Retail",
    skills: [],
    qualifications: [],
    employmentTypes: ["casual"],
    startDate: "2026-01-01",
    status: "active",
    leave: [],
    version: 1,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...extra,
  };
}

function shift(id: string, startsAt: string, endsAt: string): ShiftDemand {
  return {
    id,
    orgId: ORG,
    workplaceId: WP,
    workplaceLabel: "Sydney CBD",
    roleTitle: "Retail",
    requiredSkills: [],
    preferredSkills: [],
    requiredQualifications: [],
    startsAt,
    endsAt,
    timezone: TZ,
    requiredHeadcount: 1,
    breaks: [],
    status: "published",
    revision: 1,
    createdBy: "usr_maya",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

function assign(id: string, s: ShiftDemand, employeeId: string): ShiftAssignment {
  return { id, orgId: ORG, shiftId: s.id, employeeId, startsAt: s.startsAt, endsAt: s.endsAt, status: "confirmed", version: 1, plannedBreaks: [], createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" };
}

describe("cancel a shift and pick up shifts", () => {
  beforeEach(() => {
    jar.clear();
    const s = state();
    s.users = s.users.filter((u) => !u.id.startsWith("usr_pk_"));
    for (const id of ["usr_pk_a", "usr_pk_b", "usr_pk_c"]) s.users.push({ id, email: `${id}@example.test`, name: id, createdAt: "2026-01-01T00:00:00.000Z", isDemo: true } as never);
    s.employees = (s.employees ?? []).filter((e) => !e.id.startsWith("pk_"));
    s.shiftDemands = (s.shiftDemands ?? []).filter((x) => !x.id.startsWith("pk_"));
    s.shiftAssignments = (s.shiftAssignments ?? []).filter((x) => !x.id.startsWith("pk_") && !x.shiftId.startsWith("pk_"));
    // Keep other demo people out of these shifts' pick-up offers.
    s.employees.push(person("pk_a", "usr_pk_a"), person("pk_b", "usr_pk_b"), person("pk_c", "usr_pk_c", { status: "inactive" }));
    const wed = shift("pk_wed", at(2, 10), at(2, 17));
    const soon = shift("pk_soon", new Date(Date.now() + 12 * 3_600_000).toISOString(), new Date(Date.now() + 18 * 3_600_000).toISOString());
    s.shiftDemands.push(wed, soon);
    s.shiftAssignments.push(assign("pk_asn_wed", wed, "pk_a"), assign("pk_asn_soon", soon, "pk_a"));
    // pk_b already has 5 × 7h that week: picking up 7h more goes over 38.
    for (const d of [0, 1, 3, 4, 5]) {
      const x = shift(`pk_b_${d}`, at(d, 10), at(d, 17));
      s.shiftDemands.push(x);
      s.shiftAssignments.push(assign(`pk_asn_b_${d}`, x, "pk_b"));
    }
  });

  it("only allows cancelling up to 24 hours before the start", async () => {
    signInAs("usr_pk_a");
    const res = await cancelMyShift({ assignmentId: "pk_asn_soon" });
    expect(res.ok).toBe(false);
    expect(!res.ok && res.error).toMatch(/24 hours/);
    const mine = await myUpcomingShifts();
    expect(mine.ok && mine.data?.shifts.find((x) => x.assignmentId === "pk_asn_soon")?.canCancel).toBe(false);
    expect(mine.ok && mine.data?.shifts.find((x) => x.assignmentId === "pk_asn_wed")?.canCancel).toBe(true);
  });

  it("cancels, tells teammates, needs approval over 38 hours, and reopens when the employer declines", async () => {
    signInAs("usr_pk_b");
    expect((await cancelMyShift({ assignmentId: "pk_asn_wed" })).ok).toBe(false); // not theirs

    signInAs("usr_pk_a");
    const cancelled = await cancelMyShift({ assignmentId: "pk_asn_wed", reason: "Exam" });
    expect(cancelled.ok).toBe(true);
    expect(cancelled.ok && cancelled.data!.notified).toBeGreaterThanOrEqual(1);
    expect(state().shiftAssignments!.find((a) => a.id === "pk_asn_wed")!.status).toBe("withdrawn");
    expect(state().notifications.some((n) => n.userId === "usr_pk_b" && n.sourceKey === "roster:pickup:pk_wed")).toBe(true);
    expect(state().notifications.some((n) => n.userId === "usr_pk_c" && n.sourceKey === "roster:pickup:pk_wed")).toBe(false);

    signInAs("usr_pk_b");
    const list = await listPickupShifts();
    const offer = list.ok ? list.data!.shifts.find((x) => x.shiftId === "pk_wed") : undefined;
    expect(offer?.needsApproval).toBe(true);
    const picked = await pickUpShift({ shiftId: "pk_wed" });
    expect(picked.ok && picked.data).toEqual({ status: "accepted", needsApproval: true });
    // Nobody else can take it while it waits for approval.
    const again = await pickUpShift({ shiftId: "pk_wed" });
    expect(again.ok).toBe(false);

    const pending = state().shiftAssignments!.find((a) => a.shiftId === "pk_wed" && a.employeeId === "pk_b")!;
    signInAs("usr_maya", ORG);
    const declined = await declineAcceptedAssignment({ assignmentId: pending.id, expectedVersion: pending.version });
    expect(declined.ok).toBe(true);
    signInAs("usr_pk_b");
    const reopened = await listPickupShifts();
    expect(reopened.ok && reopened.data!.shifts.some((x) => x.shiftId === "pk_wed")).toBe(true);
  });

  it("confirms straight away when the week stays at 38 hours or less", async () => {
    const s = state();
    s.shiftAssignments = s.shiftAssignments!.filter((a) => !a.id.startsWith("pk_asn_b_"));
    signInAs("usr_pk_a");
    expect((await cancelMyShift({ assignmentId: "pk_asn_wed" })).ok).toBe(true);
    signInAs("usr_pk_b");
    const picked = await pickUpShift({ shiftId: "pk_wed" });
    expect(picked.ok && picked.data).toEqual({ status: "confirmed", needsApproval: false });
    const mine = await myUpcomingShifts();
    expect(mine.ok && mine.data!.shifts.some((x) => x.startsAt === at(2, 10) && x.status === "confirmed")).toBe(true);
  });

  it("uses the workplace's own cancel cutoff and approval line when changed", async () => {
    const org = state().organisations.find((o) => o.id === ORG)!;
    const before = org.settings.staffingPlans;
    try {
      const { emptyStaffingPlan } = await import("@/lib/workforce/auto-roster");
      org.settings.staffingPlans = { ...(before ?? {}), [WP]: { ...emptyStaffingPlan(), cancelCutoffHours: 24 * 30, weeklyApprovalHours: 50 } };
      signInAs("usr_pk_a");
      const blocked = await cancelMyShift({ assignmentId: "pk_asn_wed" });
      expect(!blocked.ok && blocked.error).toMatch(/720 hours/);
      org.settings.staffingPlans[WP]!.cancelCutoffHours = 1;
      expect((await cancelMyShift({ assignmentId: "pk_asn_wed" })).ok).toBe(true);
      // 35h already + 7h = 42h: under a 50h line, so no approval needed.
      signInAs("usr_pk_b");
      const picked = await pickUpShift({ shiftId: "pk_wed" });
      expect(picked.ok && picked.data).toEqual({ status: "confirmed", needsApproval: false });
    } finally {
      org.settings.staffingPlans = before;
    }
  });

  it("can pick back up a shift you cancelled while it is still open", async () => {
    signInAs("usr_pk_a");
    expect((await cancelMyShift({ assignmentId: "pk_asn_wed" })).ok).toBe(true);
    const list = await listPickupShifts();
    expect(list.ok && list.data!.shifts.some((x) => x.shiftId === "pk_wed")).toBe(true);
    const back = await pickUpShift({ shiftId: "pk_wed" });
    expect(back.ok).toBe(true);
  });

  it("does not offer a shift to someone who blocked that day", async () => {
    const s = state();
    s.shiftAssignments = s.shiftAssignments!.filter((a) => !a.id.startsWith("pk_asn_b_"));
    const b = s.employees!.find((e) => e.id === "pk_b")!;
    b.availability = { timezone: TZ, days: {} as never, confirmations: [], exceptions: [{ date: addDaysToDate(monday, 2), note: "", kind: "unavailable" }] };
    signInAs("usr_pk_a");
    await cancelMyShift({ assignmentId: "pk_asn_wed" });
    signInAs("usr_pk_b");
    const list = await listPickupShifts();
    expect(list.ok && list.data!.shifts.some((x) => x.shiftId === "pk_wed")).toBe(false);
    const res = await pickUpShift({ shiftId: "pk_wed" });
    expect(!res.ok && res.error).toMatch(/unavailable/);
  });
});
