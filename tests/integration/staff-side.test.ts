/**
 * The employee side of Teams in the app: shift details with who else is on (and the
 * employer's visibility setting), hours against the contract, fixing hours through the
 * manager's Approvals, and the private calendar feed.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import { handleApiRequest } from "@/server/api";
import { DEMO_IDS, seedDemoState } from "@/server/demo/seed";
import { __setStateForTests, db } from "@/server/demo/store";
import { addDaysToDate } from "@/lib/workforce/intervals";
import { weekMondayParam } from "@/lib/workforce/workplace-hrefs";
import type { Employee, ShiftAssignment } from "@/lib/domain/workforce";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined, delete: () => undefined }), headers: async () => new Headers() }));

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- loose API replies in a test
type Json = Record<string, any>;

async function call(method: string, path: string, token?: string, body?: unknown): Promise<{ status: number; body: Json }> {
  const res = await handleApiRequest(
    new Request(`http://localhost/api/v1${path}`, {
      method,
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { "content-type": "application/json" } : {}), "x-forwarded-for": "10.0.0.7" },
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
let wp: string;
let employmentId: string;
let myAssignment: string;
const TZ = "Australia/Sydney";
const nextMonday = addDaysToDate(weekMondayParam(new Date().toISOString(), TZ), 7);

/** Put someone on a published shift directly in the store, confirmed. */
function addCoworker(n: number, roleTitle: string, base: ShiftAssignment, empRole = "Team member") {
  const state = db();
  const shift = (state.shiftDemands ?? []).find((s) => s.id === base.shiftId)!;
  const empId = `wf_emp_test_${n}`;
  const e: Employee = { ...(state.employees ?? []).find((x) => x.id === base.employeeId)!, id: empId, fullName: `Person${n} Tester`, userId: undefined, email: `p${n}@example.com`, roleTitle: empRole };
  state.employees!.push(e);
  const shiftId = `shf_test_${roleTitle}_${n}`;
  state.shiftDemands!.push({ ...shift, id: shiftId, roleTitle });
  state.shiftAssignments!.push({ ...base, id: `asn_test_${n}`, shiftId, employeeId: empId, status: "confirmed" });
}

beforeAll(async () => {
  __setStateForTests(seedDemoState());
  owner = (await call("POST", "/auth/demo-login", undefined, { persona: "owner" })).body.token;
  staff = (await call("POST", "/auth/demo-login", undefined, { persona: "candidate" })).body.token;
  const state = db();
  const sam = state.users.find((u) => u.id === DEMO_IDS.sam)!;
  const ava = (state.employees ?? []).find((e) => e.id === "wf_emp_ava")!;
  ava.userId = sam.id;
  ava.email = sam.email;
  ava.status = "active";
  ava.conditions = { ...(ava.conditions ?? { effectiveFrom: "2026-01-01" }), contractedMinHoursPerWeek: 15 };
  wp = ava.workplaceIds[0]!;
  employmentId = ava.id;
  const s = ok(
    await call("POST", "/employer/teams/shifts", owner, { workplaceId: wp, roleTitle: "Merch stand", date: addDaysToDate(nextMonday, 2), startMinutes: 600, endMinutes: 1020, requiredHeadcount: 1, employeeId: employmentId }),
    "shift for Ava",
  );
  ok(await call("POST", `/employer/teams/shifts/${s.shiftId}/publish`, owner, {}), "publish");
  const mine = ok(await call("GET", "/employee/shifts", staff), "my shifts").shifts.find((x: Json) => x.roleTitle === "Merch stand");
  if (mine.status === "proposed") ok(await call("POST", `/employee/shifts/${mine.assignmentId}/respond`, staff, { accept: true }), "accept");
  myAssignment = mine.assignmentId;
});

describe("Staff side of Teams", () => {
  it("shift details: place, area and a small team listed in full, supervisor first", async () => {
    const base = db().shiftAssignments!.find((a) => a.id === myAssignment)!;
    addCoworker(1, "Merch stand", base);
    addCoworker(2, "Supervisor", base, "Shift supervisor");
    addCoworker(3, "Queue", base);
    const d = ok(await call("GET", `/employee/shifts/${myAssignment}/details`, staff), "details");
    expect(d.area).toBe("Merch stand");
    expect(d.place.label).toBeTruthy();
    expect(d.team.total).toBe(3);
    expect(d.team.grouped).toBe(false);
    expect(d.team.leads.map((p: Json) => p.name)).toEqual(["Person2 T."]);
    expect(d.team.people.map((p: Json) => p.name).sort()).toEqual(["Person1 T.", "Person3 T."]);
  });

  it("a big shift is grouped: my area listed, other areas as counts", async () => {
    const base = db().shiftAssignments!.find((a) => a.id === myAssignment)!;
    for (let n = 10; n < 30; n++) addCoworker(n, n % 2 ? "Queue" : "Stock room", base);
    const d = ok(await call("GET", `/employee/shifts/${myAssignment}/details`, staff), "details");
    expect(d.team.total).toBe(23);
    expect(d.team.grouped).toBe(true);
    expect(d.team.people.map((p: Json) => p.name)).toEqual(["Person1 T."]);
    expect(d.team.otherAreas).toEqual(expect.arrayContaining([{ area: "Queue", count: 11 }, { area: "Stock room", count: 10 }]));
  });

  it("the employer's setting: own area only, or hidden; plus address and notes", async () => {
    ok(await call("POST", "/employer/teams/staff-info", owner, { workplaceId: wp, address: "123 Elizabeth Street, Melbourne", notes: "Staff door on the laneway.", coworkers: "area" }), "save");
    const info = ok(await call("GET", "/employer/teams/staff-info", owner), "info");
    expect(info.workplaces.find((w: Json) => w.id === wp).coworkers).toBe("area");
    let d = ok(await call("GET", `/employee/shifts/${myAssignment}/details`, staff), "details");
    expect(d.place.address).toBe("123 Elizabeth Street, Melbourne");
    expect(d.place.notes).toBe("Staff door on the laneway.");
    expect(d.team.otherAreas).toEqual([]);
    expect(d.team.leads).toHaveLength(1);
    ok(await call("POST", "/employer/teams/staff-info", owner, { workplaceId: wp, coworkers: "hidden" }), "hide");
    d = ok(await call("GET", `/employee/shifts/${myAssignment}/details`, staff), "details");
    expect(d.team).toBeNull();
    expect(d.place.notes).toBe("Staff door on the laneway.");
    // Staff can't change it, and can't see someone else's shift.
    expect((await call("POST", "/employer/teams/staff-info", staff, { workplaceId: wp, coworkers: "everyone" })).status).toBeGreaterThanOrEqual(401);
    expect((await call("GET", "/employee/shifts/asn_test_1/details", staff)).status).toBe(404);
  });

  it("this week against the contract", async () => {
    const w = ok(await call("GET", "/employee/week", staff), "week");
    const job = w.jobs.find((j: Json) => j.employmentId === employmentId);
    expect(job.minWeeklyHours).toBe(15);
    expect(typeof job.rosteredMinutes).toBe("number");
  });

  it("fix hours: staff asks, manager sees it in Approvals and approves, staff sees the answer", async () => {
    const day = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    const startsAt = new Date(`${day}T09:00:00+11:00`).toISOString();
    const endsAt = new Date(`${day}T17:30:00+11:00`).toISOString();
    expect((await call("POST", "/employee/fix-requests", staff, { employmentId, reason: "x" })).status).toBe(400);
    ok(await call("POST", "/employee/fix-requests", staff, { employmentId, startsAt, endsAt, reason: "Forgot to clock out" }), "ask");
    const mine = ok(await call("GET", "/employee/fix-requests", staff), "mine").requests;
    expect(mine[0].status).toBe("pending");
    const appr = ok(await call("GET", `/employer/teams/approvals?workplaceId=${wp}`, owner), "approvals");
    const fix = appr.fixes.find((f: Json) => f.reason === "Forgot to clock out");
    expect(fix).toBeTruthy();
    ok(await call("POST", `/employer/teams/fix-requests/${fix.correctionId}/decide`, owner, { approve: true }), "approve");
    const after = ok(await call("GET", "/employee/fix-requests", staff), "after").requests;
    expect(after[0].status).toBe("approved");
    const ts = (db().timesheets ?? []).find((t) => t.employeeId === employmentId && t.startsAt === startsAt);
    expect(ts?.status).toBe("submitted");
    // Deciding twice is refused with a message.
    expect((await call("POST", `/employer/teams/fix-requests/${fix.correctionId}/decide`, owner, { approve: false })).status).toBe(400);
  });

  it("calendar feed: private link gives the shifts as iCalendar; a changed link is refused", async () => {
    const link = ok(await call("GET", "/employee/calendar-link", staff), "link");
    expect(link.webcal.startsWith("webcal:")).toBe(true);
    const token = link.https.split("/calendar/")[1];
    const { GET } = await import("@/app/calendar/[token]/route");
    const res = await GET(new Request(link.https), { params: Promise.resolve({ token }) });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/calendar");
    const text = await res.text();
    expect(text).toContain("BEGIN:VCALENDAR");
    expect(text).toContain(`UID:${myAssignment}@matchbase.com.au`);
    expect(text).toContain("Merch stand");
    const bad = await GET(new Request(link.https), { params: Promise.resolve({ token: token!.replace(/(.)\.ics$/, (_m: string, c: string) => `${c === "A" ? "B" : "A"}.ics`) }) });
    expect(bad.status).toBe(404);
  });
});
