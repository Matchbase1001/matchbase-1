import { beforeEach, describe, expect, it, vi } from "vitest";
import { encodeSession } from "@/server/auth/session";
import { SESSION_COOKIE } from "@/server/auth/cookie-name";
import { db } from "@/server/demo/store";
import type { DemoState } from "@/server/demo/state";
import type { Employee } from "@/lib/domain/workforce";
import { __resetWorkforceRepoCacheForTests, getWorkforceRepo } from "@/server/db";
import { recordAttendanceEvent } from "@/server/actions/attendance";
import { flagsForTimesheet } from "@/lib/workforce/time-exceptions";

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
  jar.set(SESSION_COOKIE, encodeSession({ uid: userId, org: orgId, exp: Math.floor(Date.now() / 1000) + 3600, at: Math.floor(Date.now() / 1000) }));
}

function ensureAttendanceEmployee(): Employee {
  const s = state();
  s.employees ??= [];
  s.attendanceEvents ??= [];
  s.timesheets ??= [];
  const at = new Date().toISOString();
  if (!s.users.some((u) => u.id === "usr_geofence_fixture")) {
    s.users.push({
      id: "usr_geofence_fixture",
      email: "geofence.fixture@northwind.demo",
      name: "Attendance Repo Fixture",
      createdAt: at,
      isDemo: true,
    });
  }
  const existing = s.employees.find((e) => e.id === "emp_geofence_fixture");
  if (existing) {
    existing.status = "active";
    existing.userId = "usr_geofence_fixture";
    existing.endDate = undefined;
    return existing;
  }
  const emp: Employee = {
    id: "emp_geofence_fixture",
    orgId: "org_northwind",
    userId: "usr_geofence_fixture",
    fullName: "Attendance Repo Fixture",
    email: "geofence.fixture@northwind.demo",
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
  s.attendanceEvents = (s.attendanceEvents ?? []).filter((e) => e.employeeId !== "emp_geofence_fixture");
  s.timesheets = (s.timesheets ?? []).filter((t) => t.employeeId !== "emp_geofence_fixture");
  ensureAttendanceEmployee();
});

// Royal Exhibition Building with a 500 m clock-in area on the demo org's main workplace.
const REB = { latitude: -37.8047, longitude: 144.9717 };
function fenceMainWorkplace(on: boolean) {
  const org = state().organisations.find((o) => o.id === "org_northwind")!;
  org.workplaces ??= [];
  let wp = org.workplaces.find((w) => w.id === "wp_main");
  if (!wp) {
    wp = { id: "wp_main", label: "Royal Exhibition Building" };
    org.workplaces.push(wp);
  }
  if (on) Object.assign(wp, { latitude: REB.latitude, longitude: REB.longitude, geofenceRadiusM: 500 });
  else Object.assign(wp, { latitude: undefined, longitude: undefined, geofenceRadiusM: undefined });
}

describe("clock-in area (geofence) on recordAttendanceEvent", () => {
  it("refuses clock in from across town and saves nothing", async () => {
    fenceMainWorkplace(true);
    const emp = ensureAttendanceEmployee();
    signInAs(emp.userId!);
    const res = await recordAttendanceEvent({
      clientOpId: "op-geo-far-0001",
      kind: "clock_in",
      deviceAt: "2027-02-04T09:00:00.000Z",
      employmentId: emp.id,
      location: { latitude: -37.8183, longitude: 144.9671, accuracyM: 20 },
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toMatch(/Clocking is only allowed within 500 m/);
    const events = await getWorkforceRepo().listAttendanceEvents(emp.orgId, { employeeId: emp.id });
    expect(events.some((e) => e.clientOpId === "op-geo-far-0001")).toBe(false);
    fenceMainWorkplace(false);
  });

  it("refuses clock in with no location and says how to fix it", async () => {
    fenceMainWorkplace(true);
    const emp = ensureAttendanceEmployee();
    signInAs(emp.userId!);
    const res = await recordAttendanceEvent({ clientOpId: "op-geo-none-0001", kind: "clock_in", deviceAt: "2027-02-04T09:00:00.000Z", employmentId: emp.id, locationError: "permission_denied" });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toMatch(/Location is turned off/);
    fenceMainWorkplace(false);
  });

  it("accepts clock in and out at the venue, keeps the evidence, and the timesheet is clean", async () => {
    fenceMainWorkplace(true);
    const emp = ensureAttendanceEmployee();
    signInAs(emp.userId!);
    const inRes = await recordAttendanceEvent({
      clientOpId: "op-geo-in-0001",
      kind: "clock_in",
      deviceAt: "2027-02-03T23:00:00.000Z",
      employmentId: emp.id,
      location: { latitude: -37.804, longitude: 144.972, accuracyM: 12 },
    });
    expect(inRes.ok).toBe(true);
    const outRes = await recordAttendanceEvent({
      clientOpId: "op-geo-out-0001",
      kind: "clock_out",
      deviceAt: "2027-02-04T03:00:00.000Z",
      employmentId: emp.id,
      location: { latitude: -37.805, longitude: 144.971, accuracyM: 15 },
    });
    expect(outRes.ok).toBe(true);
    const events = await getWorkforceRepo().listAttendanceEvents(emp.orgId, { employeeId: emp.id });
    const clockIn = events.find((e) => e.clientOpId === "op-geo-in-0001")!;
    expect((clockIn.metadata as { geo: { status: string; distanceM: number } }).geo).toMatchObject({ status: "inside", workplaceId: "wp_main" });
    const ts = (state().timesheets ?? []).find((t) => t.employeeId === emp.id && t.startsAt === "2027-02-03T23:00:00.000Z");
    expect(ts?.status).toBe("submitted");
    expect(flagsForTimesheet({ timesheet: ts!, events, locationRequired: true })).toEqual([]);
    fenceMainWorkplace(false);
  });

  it("accepts a vague position but flags the timesheet for review", async () => {
    fenceMainWorkplace(true);
    const emp = ensureAttendanceEmployee();
    signInAs(emp.userId!);
    const vague = { latitude: -37.79966, longitude: 144.9717, accuracyM: 300 };
    expect((await recordAttendanceEvent({ clientOpId: "op-geo-vin-0001", kind: "clock_in", deviceAt: "2027-02-05T23:00:00.000Z", employmentId: emp.id, location: vague })).ok).toBe(true);
    expect((await recordAttendanceEvent({ clientOpId: "op-geo-vout-0001", kind: "clock_out", deviceAt: "2027-02-06T01:00:00.000Z", employmentId: emp.id, location: vague })).ok).toBe(true);
    const events = await getWorkforceRepo().listAttendanceEvents(emp.orgId, { employeeId: emp.id });
    const ts = (state().timesheets ?? []).find((t) => t.employeeId === emp.id && t.startsAt === "2027-02-05T23:00:00.000Z")!;
    expect(flagsForTimesheet({ timesheet: ts, events, locationRequired: true })).toContain("location_uncertain");
    fenceMainWorkplace(false);
  });

  it("applies no check where the workplace has no clock-in area", async () => {
    fenceMainWorkplace(false);
    const emp = ensureAttendanceEmployee();
    signInAs(emp.userId!);
    expect((await recordAttendanceEvent({ clientOpId: "op-geo-open-0001", kind: "clock_in", deviceAt: "2027-02-07T09:00:00.000Z", employmentId: emp.id })).ok).toBe(true);
  });
});
