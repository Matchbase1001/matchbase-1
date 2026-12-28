/**
 * The whole Teams flow through the app's API, as one owner and one employee:
 * staffing plan → auto-roster → publish → accept → clock in (GPS area, outside, QR) →
 * break → clock out → timesheet → approve; plus leave, can't-work times, swaps,
 * replace/remove, shift create/cancel, people edits, chat and announcements.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { SessionResponse } from "@/lib/api/contracts";
import { handleApiRequest } from "@/server/api";
import { DEMO_IDS, seedDemoState } from "@/server/demo/seed";
import { __setStateForTests, db } from "@/server/demo/store";
import { addDaysToDate } from "@/lib/workforce/intervals";
import { weekMondayParam } from "@/lib/workforce/workplace-hrefs";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined, delete: () => undefined }), headers: async () => new Headers() }));

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- loose API replies in a test
type Json = Record<string, any> & { error?: { code: string; message: string; fields?: Record<string, string> } };

async function call(method: string, path: string, token?: string, body?: unknown): Promise<{ status: number; body: Json }> {
  const res = await handleApiRequest(
    new Request(`http://localhost/api/v1${path}`, {
      method,
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { "content-type": "application/json" } : {}), "x-forwarded-for": "10.0.0.9" },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),
  );
  return { status: res.status, body: (await res.json().catch(() => null)) as Json };
}
const ok = (r: { status: number; body: Json }, what: string) => {
  if (r.status !== 200) throw new Error(`${what}: ${r.status} ${JSON.stringify(r.body?.error ?? r.body)}`);
  return r.body;
};

let owner: string;
let staff: string;
let staff2: string;
const ben = "wf_emp_ben";
let wp: string;
let employmentId: string;
const TZ = "Australia/Sydney";
const nextMonday = addDaysToDate(weekMondayParam(new Date().toISOString(), TZ), 7);
const op = () => `op_${Math.random().toString(36).slice(2, 12)}`;

beforeAll(async () => {
  __setStateForTests(seedDemoState());
  owner = (await call("POST", "/auth/demo-login", undefined, { persona: "owner" })).body.token;
  staff = (await call("POST", "/auth/demo-login", undefined, { persona: "candidate" })).body.token;
  // Give the demo job seeker a staff record at the owner's business (the invite path is tested elsewhere).
  const state = db();
  const sam = state.users.find((u) => u.id === DEMO_IDS.sam)!;
  const ava = (state.employees ?? []).find((e) => e.id === "wf_emp_ava")!;
  ava.userId = sam.id;
  ava.email = sam.email;
  ava.status = "active";
  wp = ava.workplaceIds[0]!;
  employmentId = ava.id;
  // A second employee with a login (the demo hiring manager), for swaps.
  staff2 = (await call("POST", "/auth/demo-login", undefined, { persona: "hiring_manager" })).body.token;
  const priyaUser = state.users.find((u) => u.id === DEMO_IDS.priya)!;
  const benRec = (state.employees ?? []).find((e) => e.id === ben)!;
  benRec.userId = priyaUser.id;
  benRec.email = priyaUser.email;
  benRec.status = "active";
  benRec.workplaceIds = [wp];
});

describe("Teams flow", () => {
  it("owner: overview, people, schedule and clock-method load", async () => {
    const ov = ok(await call("GET", `/employer/teams/overview?workplaceId=${wp}`, owner), "overview");
    expect(ov.workspace.id).toBe(wp);
    expect(Array.isArray(ov.clockLog)).toBe(true);
    ok(await call("GET", `/employer/teams/people?workplaceId=${wp}`, owner), "people");
    ok(await call("GET", `/employer/teams/people/${employmentId}`, owner), "person");
    ok(await call("GET", `/employer/teams/schedule?workplaceId=${wp}&week=${nextMonday}`, owner), "schedule");
    ok(await call("GET", "/employer/teams/clock-method", owner), "clock method");
    ok(await call("GET", `/employer/teams/approvals?workplaceId=${wp}`, owner), "approvals");
  });

  it("owner: edit a person's role, type, hours and pay", async () => {
    ok(await call("PATCH", `/employer/teams/people/${employmentId}`, owner, { roleTitle: "Part-time supervisor", employmentType: "part_time", minWeeklyHours: 15, maxWeeklyHours: null, hourlyRateCents: 3150 }), "edit person");
    const p = ok(await call("GET", `/employer/teams/people/${employmentId}`, owner), "person");
    expect(p.roleTitle).toBe("Part-time supervisor");
    expect(p.minWeeklyHours).toBe(15);
    ok(await call("PATCH", `/employer/teams/people/${employmentId}`, owner, { annualSalaryCents: 6_500_000 }), "salary");
    const s = ok(await call("GET", `/employer/teams/people/${employmentId}`, owner), "person");
    expect(s.annualSalaryCents).toBe(6_500_000);
    ok(await call("PATCH", `/employer/teams/people/${employmentId}`, owner, { hourlyRateCents: 3150, annualSalaryCents: null }), "back to hourly");
  });

  it("owner: staffing plan, auto-roster preview and apply, publish", async () => {
    const plan = ok(await call("GET", `/employer/staffing-plan?workplaceId=${wp}`, owner), "plan").plan;
    const day = { open: 600, close: 1080, needs: [{ start: 600, end: 1080, people: 2 }] };
    const days = Object.fromEntries(["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((d) => [d, day]));
    ok(await call("PUT", "/employer/staffing-plan", owner, { workplaceId: wp, plan: { ...plan, days } }), "save plan");
    const preview = ok(await call("GET", `/employer/auto-roster?week=${nextMonday}&workplaceId=${wp}`, owner), "preview");
    expect(preview.planReady).toBe(true);
    expect(preview.shifts.length).toBeGreaterThan(0);
    const applied = ok(await call("POST", "/employer/auto-roster", owner, { week: nextMonday, workplaceId: wp }), "apply");
    expect(applied.created + (applied.filled ?? 0)).toBeGreaterThan(0);
    const pub = ok(await call("POST", "/employer/roster/publish-week", owner, { week: nextMonday, workplaceId: wp }), "publish");
    expect(pub).toBeTruthy();
  });

  it("staff: sees and accepts a shift", async () => {
    const shifts = ok(await call("GET", "/employee/shifts", staff), "my shifts").shifts as Json[];
    const mine = shifts.filter((s) => s.employmentId === employmentId);
    expect(mine.length).toBeGreaterThan(0);
    const proposed = mine.find((s) => s.status === "proposed");
    if (proposed) ok(await call("POST", `/employee/shifts/${proposed.assignmentId}/respond`, staff, { accept: true }), "accept");
    const again = ok(await call("GET", "/employee/shifts", staff), "my shifts").shifts as Json[];
    expect(again.find((s) => s.assignmentId === proposed?.assignmentId)?.status ?? "accepted").not.toBe("proposed");
  });

  it("staff: can't-work times and leave", async () => {
    ok(await call("PUT", "/employee/unavailable", staff, { employmentId, entries: [{ date: addDaysToDate(nextMonday, 14), startMinutes: 840, endMinutes: 960, note: "Uni" }] }), "unavailable");
    const leave = ok(
      await call("POST", "/employee/leave", staff, { employmentId, kind: "annual", startsAt: `${addDaysToDate(nextMonday, 21)}T00:00:00.000Z`, endsAt: `${addDaysToDate(nextMonday, 22)}T00:00:00.000Z`, note: "Trip" }),
      "leave",
    );
    expect(leave).toBeTruthy();
    const ap = ok(await call("GET", `/employer/teams/approvals?workplaceId=${wp}`, owner), "approvals");
    const l = (ap.leave as Json[]).find((x) => x.employeeId === employmentId);
    expect(l).toBeTruthy();
    ok(await call("POST", `/employer/teams/leave/${l!.leaveId}/decide`, owner, { approve: true }), "approve leave");
  });

  it("staff: clock in, break, clock out; owner sees it and approves the timesheet", async () => {
    // A clock-in area around the shop; first a punch from far away, then from inside.
    ok(await call("POST", `/employer/teams/workspaces/${wp}/clock-area`, owner, { latitude: -33.8688, longitude: 151.2093, radiusM: 150 }), "clock area");
    const far = await call("POST", "/employee/clock", staff, { employmentId, kind: "clock_in", clientOpId: op(), deviceAt: new Date().toISOString(), location: { latitude: -37.81, longitude: 144.96, accuracyM: 10 } });
    expect(far.status).toBe(400);
    const noLoc = await call("POST", "/employee/clock", staff, { employmentId, kind: "clock_in", clientOpId: op(), deviceAt: new Date().toISOString(), locationError: "permission_denied" });
    expect(noLoc.status).toBe(400);
    const here = { latitude: -33.8689, longitude: 151.2094, accuracyM: 12 };
    // Started 3 hours ago, finishing 30 minutes ago: at night this shift crosses midnight.
    const start = Date.now() - 3 * 3_600_000;
    ok(await call("POST", "/employee/clock", staff, { employmentId, kind: "clock_in", clientOpId: op(), deviceAt: new Date(start).toISOString(), location: here }), "clock in");
    // Clocking in twice is refused (a conflict with the current state).
    expect((await call("POST", "/employee/clock", staff, { employmentId, kind: "clock_in", clientOpId: op(), deviceAt: new Date(start + 60_000).toISOString(), location: here })).status).toBe(409);
    ok(await call("POST", "/employee/clock", staff, { employmentId, kind: "break_start", breakPaid: false, clientOpId: op(), deviceAt: new Date(start + 3_600_000).toISOString() }), "break");
    ok(await call("POST", "/employee/clock", staff, { employmentId, kind: "break_end", clientOpId: op(), deviceAt: new Date(start + 3_600_000 + 30 * 60_000).toISOString() }), "end break");
    const ov = ok(await call("GET", `/employer/teams/overview?workplaceId=${wp}`, owner), "overview");
    const row = (ov.clockLog as Json[]).find((x) => x.employeeId === employmentId);
    expect(row?.state).toBe("clocked_in");
    const out = ok(await call("POST", "/employee/clock", staff, { employmentId, kind: "clock_out", clientOpId: op(), deviceAt: new Date(start + 150 * 60_000).toISOString(), location: here }), "clock out");
    expect(out.timesheetId).toBeTruthy();
    const ov2 = ok(await call("GET", `/employer/teams/overview?workplaceId=${wp}`, owner), "overview");
    const row2 = (ov2.clockLog as Json[]).find((x) => x.employeeId === employmentId)!;
    expect(row2.state).toBe("clocked_out");
    expect((row2.punches as Json[]).map((p) => p.kind)).toEqual(["clock_in", "break_start", "break_end", "clock_out"]);
    expect((row2.punches as Json[])[0]!.method).toBe("gps");
    const ap = ok(await call("GET", `/employer/teams/approvals?workplaceId=${wp}`, owner), "approvals");
    const ts = (ap.timesheets as Json[]).find((t) => t.timesheetId === out.timesheetId);
    expect(ts).toBeTruthy();
    expect(ts!.paidMinutes).toBe(120);
    ok(await call("POST", "/employer/teams/timesheets/approve", owner, { ids: [out.timesheetId] }), "approve timesheet");
    const work = ok(await call("GET", "/employee/work", staff), "my work");
    expect(work).toBeTruthy();
  });

  it("owner: create, assign, replace, remove and cancel a shift", async () => {
    const date = addDaysToDate(nextMonday, 2);
    const created = ok(await call("POST", "/employer/teams/shifts", owner, { workplaceId: wp, roleTitle: "Team member", date, startMinutes: 720, endMinutes: 1020, requiredHeadcount: 1 }), "create shift");
    const shiftId = created.shiftId ?? created.id;
    expect(shiftId).toBeTruthy();
    const opts = ok(await call("GET", `/employer/teams/shifts/${shiftId}/options`, owner), "options");
    const people = (opts.options ?? opts.people ?? opts.candidates ?? []) as Json[];
    expect(people.length).toBeGreaterThan(1);
    const first = people[0]!.employeeId as string;
    const second = people.find((p) => p.employeeId !== first)!.employeeId as string;
    const a = ok(await call("POST", `/employer/teams/shifts/${shiftId}/assign`, owner, { employeeId: first }), "assign");
    const assignmentId = a.assignmentId;
    expect(assignmentId).toBeTruthy();
    ok(await call("POST", `/employer/teams/assignments/${assignmentId}/remove`, owner, { replaceWith: second }), "replace");
    const sched = ok(await call("GET", `/employer/teams/schedule?workplaceId=${wp}&week=${nextMonday}`, owner), "schedule");
    const line = (sched.days as Json[]).flatMap((d) => d.shifts as Json[]).find((s) => s.shiftId === shiftId)!;
    expect((line.people as Json[]).map((p) => p.employeeId)).toEqual([second]);
    ok(await call("POST", `/employer/teams/shifts/${shiftId}/publish`, owner, {}), "publish one");
    ok(await call("POST", `/employer/teams/shifts/${shiftId}/cancel`, owner, { draft: false }), "cancel");
  });

  it("staff: swap options and pick-up list load", async () => {
    const shifts = ok(await call("GET", "/employee/shifts", staff), "my shifts").shifts as Json[];
    const accepted = shifts.find((s) => s.employmentId === employmentId && (s.status === "accepted" || s.status === "confirmed"));
    if (accepted) ok(await call("GET", `/employee/shifts/${accepted.assignmentId}/swap-options`, staff), "swap options");
    ok(await call("GET", "/employee/pickup", staff), "pickup");
    ok(await call("GET", "/employee/swaps", staff), "swaps");
  });

  it("chat and announcements reach the employee", async () => {
    ok(await call("POST", "/employer/teams/announcements", owner, { workplaceId: wp, body: "Briefing 9:40 at the north door." }), "announce");
    const board = ok(await call("GET", "/teams/announcements", staff), "board");
    expect(board.items.length).toBeGreaterThan(0);
    const chats = ok(await call("GET", "/teams/chat", staff), "chats");
    expect(chats.rooms.length).toBeGreaterThan(0);
  });

  it("break before clocking in is refused", async () => {
    const r = await call("POST", "/employee/clock", staff, { employmentId, kind: "break_start", clientOpId: op(), deviceAt: new Date().toISOString() });
    expect([400, 409]).toContain(r.status);
  });

  it("QR code: clock in with the tablet code; QR-required refuses GPS only", async () => {
    const { createKioskDevice, pairKioskDevice, kioskFromCookie, currentKioskCode } = await import("@/server/clock-kiosk");
    const { pairToken } = await createKioskDevice({ orgId: DEMO_IDS.northwind, workplaceId: wp, label: "Counter", userId: DEMO_IDS.maya });
    const session = await kioskFromCookie(await pairKioskDevice(pairToken));
    expect(session?.device.label).toBe("Counter");
    ok(await call("POST", "/employer/teams/clock-method", owner, { workplaceId: wp, method: "scan" }), "require scan");
    const gps = await call("POST", "/employee/clock", staff, { employmentId, kind: "clock_in", clientOpId: op(), deviceAt: new Date().toISOString(), location: { latitude: -33.8689, longitude: 151.2094, accuracyM: 12 } });
    expect(gps.status).toBe(400);
    expect(gps.body.error?.message).toMatch(/Scan/);
    const { code } = currentKioskCode(session!);
    const link = `https://www.matchbase.com.au/clock/k?c=${encodeURIComponent(code)}`;
    const t0 = Date.now() - 20 * 60_000;
    ok(await call("POST", "/employee/clock", staff, { employmentId, kind: "clock_in", clientOpId: op(), deviceAt: new Date(t0).toISOString(), kioskCode: link, location: { latitude: -37.81, longitude: 144.96, accuracyM: 10 } }), "scan in (phone elsewhere)");
    const out = ok(await call("POST", "/employee/clock", staff, { employmentId, kind: "clock_out", clientOpId: op(), deviceAt: new Date().toISOString(), kioskCode: code }), "scan out");
    const ov = ok(await call("GET", `/employer/teams/overview?workplaceId=${wp}`, owner), "overview");
    const row = (ov.clockLog as Json[]).find((x) => x.employeeId === employmentId)!;
    const scans = (row.punches as Json[]).filter((p) => p.method === "qr");
    expect(scans.length).toBeGreaterThanOrEqual(2);
    expect(scans.some((p) => p.flagged)).toBe(true);
    // A tampered code is refused.
    const bad = await call("POST", "/employee/clock", staff, { employmentId, kind: "clock_in", clientOpId: op(), deviceAt: new Date().toISOString(), kioskCode: code.slice(0, -2) + "xx" });
    expect(bad.status).toBe(400);
    ok(await call("POST", "/employer/teams/clock-method", owner, { workplaceId: wp, method: "location" }), "back to GPS");
    // The manager can send a timesheet back to be fixed.
    const ap = ok(await call("GET", `/employer/teams/approvals?workplaceId=${wp}`, owner), "approvals");
    expect((ap.timesheets as Json[]).some((t) => t.timesheetId === out.timesheetId)).toBe(true);
    ok(await call("POST", `/employer/teams/timesheets/${out.timesheetId}/return`, owner, { reason: "Please add your meal break" }), "return timesheet");
  });

  it("decline a shift and swap a shift between two employees", async () => {
    const date = addDaysToDate(nextMonday, 4);
    const a1 = ok(await call("POST", "/employer/teams/shifts", owner, { workplaceId: wp, roleTitle: "Team member", date, startMinutes: 600, endMinutes: 900, requiredHeadcount: 1, employeeId: employmentId }), "shift for Ava");
    ok(await call("POST", `/employer/teams/shifts/${a1.shiftId}/publish`, owner, {}), "publish");
    const mine = (ok(await call("GET", "/employee/shifts", staff), "shifts").shifts as Json[]).find((x) => x.assignmentId === a1.assignmentId);
    expect(mine).toBeTruthy();
    ok(await call("POST", `/employee/shifts/${mine!.assignmentId}/respond`, staff, { accept: true }), "accept");
    // Ask Ben to take it.
    const opts = ok(await call("GET", `/employee/shifts/${mine!.assignmentId}/swap-options`, staff), "swap options");
    const list = (opts.options ?? opts.people ?? opts.coworkers ?? []) as Json[];
    const toBen = list.find((p) => p.employeeId === ben);
    expect(toBen).toBeTruthy();
    const req = ok(await call("POST", `/employee/shifts/${mine!.assignmentId}/swap`, staff, { toEmployeeId: ben, note: "Uni exam" }), "request swap");
    const swaps2 = ok(await call("GET", "/employee/swaps", staff2), "ben swaps");
    const incoming = (swaps2.swaps as Json[]).find((x) => x.swapId === req.swapId && x.direction === "incoming");
    expect(incoming).toBeTruthy();
    ok(await call("POST", `/employee/swaps/${incoming!.swapId}/respond`, staff2, { response: "accept" }), "ben accepts");
    const ap = ok(await call("GET", `/employer/teams/approvals?workplaceId=${wp}`, owner), "approvals");
    const sw = ((ap.swaps ?? []) as Json[]).find((x) => x.swapId === req.swapId);
    expect(sw).toBeTruthy();
    ok(await call("POST", `/employer/teams/swaps/${req.swapId}/decide`, owner, { decision: "approve" }), "approve swap");
    const sched = ok(await call("GET", `/employer/teams/schedule?workplaceId=${wp}&week=${nextMonday}`, owner), "schedule");
    const line = (sched.days as Json[]).flatMap((d) => d.shifts as Json[]).find((x) => x.shiftId === a1.shiftId)!;
    expect((line.people as Json[]).map((p) => p.employeeId)).toEqual([ben]);
    // Ben declines a different, proposed shift: it shows as open again.
    const b2 = ok(await call("POST", "/employer/teams/shifts", owner, { workplaceId: wp, roleTitle: "Team member", date: addDaysToDate(nextMonday, 1), startMinutes: 600, endMinutes: 720, requiredHeadcount: 1, employeeId: ben }), "shift for Ben");
    ok(await call("POST", `/employer/teams/shifts/${b2.shiftId}/publish`, owner, {}), "publish");
    const benShift = (ok(await call("GET", "/employee/shifts", staff2), "ben shifts").shifts as Json[]).find((x) => x.status === "proposed");
    expect(benShift).toBeTruthy();
    ok(await call("POST", `/employee/shifts/${benShift!.assignmentId}/respond`, staff2, { accept: false }), "decline");
    const sched2 = ok(await call("GET", `/employer/teams/schedule?workplaceId=${wp}&week=${nextMonday}`, owner), "schedule");
    const line2 = (sched2.days as Json[]).flatMap((d) => d.shifts as Json[]).find((x) => x.shiftId === b2.shiftId)!;
    expect(line2.open).toBe(1);
  });

  it("edge cases answer with a clear message, never a crash", async () => {
    const results: Record<string, { status: number; msg?: string }> = {};
    const probe = async (name: string, r: Promise<{ status: number; body: Json }>) => {
      const x = await r;
      results[name] = { status: x.status, msg: x.body?.error?.message };
    };
    await probe("publish empty week", call("POST", "/employer/roster/publish-week", owner, { week: addDaysToDate(nextMonday, 70), workplaceId: wp }));
    await probe("approve unknown timesheet", call("POST", "/employer/teams/timesheets/approve", owner, { ids: ["ts_nope"] }));
    await probe("unknown person", call("GET", "/employer/teams/people/emp_nope", owner));
    await probe("unknown shift options", call("GET", "/employer/teams/shifts/shf_nope/options", owner));
    await probe("staff tries manager page", call("GET", `/employer/teams/overview?workplaceId=${wp}`, staff));
    await probe("staff tries approving", call("POST", "/employer/teams/timesheets/approve", staff, { ids: ["x"] }));
    await probe("staff responds to someone else's shift", call("POST", "/employee/shifts/asn_nope/respond", staff, { accept: true }));
    await probe("leave ends before it starts", call("POST", "/employee/leave", staff, { employmentId, kind: "annual", startsAt: "2027-03-02T00:00:00.000Z", endsAt: "2027-03-01T00:00:00.000Z" }));
    await probe("clock in for another person's job", call("POST", "/employee/clock", staff, { employmentId: "wf_emp_priya", kind: "clock_in", clientOpId: op(), deviceAt: new Date().toISOString() }));
    await probe("unknown workplace plan", call("PUT", "/employer/staffing-plan", owner, { workplaceId: "wp_nope", plan: {} }));
    for (const [name, r] of Object.entries(results)) {
      expect(r.status, name).toBeGreaterThanOrEqual(200);
      expect(r.status, `${name} should not be a server error`).toBeLessThan(500);
    }
    expect(results["staff tries manager page"]!.status).toBeGreaterThanOrEqual(401);
    expect(results["staff tries approving"]!.status).toBeGreaterThanOrEqual(401);
    expect(results["clock in for another person's job"]!.status).toBeGreaterThanOrEqual(400);
  });

  it("overnight shifts: 10pm to 6am ends the next morning", async () => {
    const date = addDaysToDate(nextMonday, 3);
    const r = ok(await call("POST", "/employer/teams/shifts", owner, { workplaceId: wp, roleTitle: "Bump-in crew", date, startMinutes: 22 * 60, endMinutes: 6 * 60, requiredHeadcount: 3 }), "overnight");
    const sched = ok(await call("GET", `/employer/teams/schedule?workplaceId=${wp}&week=${nextMonday}`, owner), "schedule");
    const line = (sched.days as Json[]).flatMap((d) => d.shifts as Json[]).find((x) => x.shiftId === r.shiftId)!;
    expect((new Date(line.endsAt).getTime() - new Date(line.startsAt).getTime()) / 3_600_000).toBe(8);
    expect((await call("POST", "/employer/teams/shifts", owner, { workplaceId: wp, roleTitle: "x", date, startMinutes: 600, endMinutes: 600, requiredHeadcount: 1 })).status).toBe(400);
    expect((await call("POST", "/employer/teams/shifts", owner, { workplaceId: wp, roleTitle: "x", date, startMinutes: 360, endMinutes: 360 + 17 * 60, requiredHeadcount: 1 })).status).toBe(400);
  });
});

