import { beforeEach, describe, expect, it, vi } from "vitest";
import { encodeSession } from "@/server/auth/session";
import { SESSION_COOKIE } from "@/server/auth/cookie-name";
import { db } from "@/server/demo/store";
import { saveWeeklyTimesheet, createShift } from "@/server/actions/workforce";
import type { DemoState } from "@/server/demo/state";
import { ensureBuiltInSets } from "@/server/demo/access-backfill";
import { newId } from "@/server/util/ids";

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
const signInAs = (userId: string, orgId: string) =>
  jar.set(SESSION_COOKIE, encodeSession({ uid: userId, org: orgId, exp: Math.floor(Date.now() / 1000) + 3600, at: Math.floor(Date.now() / 1000) }));

function ensureCreateOnlyMember() {
  const s = state();
  ensureBuiltInSets(s as never, "org_northwind");
  const setId = newId("pset");
  s.permissionSets ??= [];
  s.permissionSets.push({
    id: setId,
    orgId: "org_northwind",
    name: "Timesheet create only",
    description: "test",
    permissions: ["timesheets:create", "employees:view", "roster:view"],
    version: 1,
    createdAt: "2026-01-01",
    updatedAt: "2026-01-01",
  } as never);
  if (!s.users.some((u) => u.id === "usr_ts_create_only")) {
    s.users.push({ id: "usr_ts_create_only", name: "Create Only", email: "createonly@x.demo" } as never);
  }
  s.members = (s.members ?? []).filter((m) => m.userId !== "usr_ts_create_only");
  s.members.push({
    id: "mem_ts_create_only",
    orgId: "org_northwind",
    userId: "usr_ts_create_only",
    role: "member",
    permissionSetId: setId,
    createdAt: "2026-01-01",
  } as never);
}

describe("saveWeeklyTimesheet permissions + idempotency", () => {
  beforeEach(() => jar.clear());

  it("rejects approval when the actor only has timesheets:create", async () => {
    ensureCreateOnlyMember();
    const emp = state().employees!.find((e) => e.orgId === "org_northwind" && e.status === "active")!;
    signInAs("usr_ts_create_only", "org_northwind");
    const res = await saveWeeklyTimesheet({
      employeeId: emp.id,
      monday: "2026-11-02",
      approve: true,
      lines: [{ earningsRate: "Ordinary hours", days: [8, 0, 0, 0, 0, 0, 0] }],
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toMatch(/timesheets:approve|Approve|approv/i);
  });

  it("saves once and is idempotent on repeat without changes", async () => {
    signInAs("usr_maya", "org_northwind");
    const emp = state().employees!.find((e) => e.orgId === "org_northwind" && e.status === "active")!;
    const monday = "2026-11-09";
    // Clear prior manual rows for a clean count.
    state().timesheets = (state().timesheets ?? []).filter(
      (t) => !(t.employeeId === emp.id && t.source === "manual" && t.startsAt.startsWith("2026-11")),
    );
    const first = await saveWeeklyTimesheet({
      employeeId: emp.id,
      monday,
      lines: [{ earningsRate: "Ordinary hours", days: [7.5, 0, 0, 0, 0, 0, 0] }],
    });
    expect(first.ok).toBe(true);
    if (first.ok) expect(first.data?.count).toBe(1);
    const second = await saveWeeklyTimesheet({
      employeeId: emp.id,
      monday,
      lines: [{ earningsRate: "Ordinary hours", days: [7.5, 0, 0, 0, 0, 0, 0] }],
    });
    expect(second.ok).toBe(true);
    if (second.ok) expect(second.data?.unchanged).toBe(true);
    const manual = (state().timesheets ?? []).filter(
      (t) => t.employeeId === emp.id && t.source === "manual" && t.earningsRate === "Ordinary hours",
    );
    const weekRows = manual.filter((t) => t.startsAt.includes("2026-11-09") || t.startsAt.slice(0, 10) >= "2026-11-08");
    // Should not double-create for the same week cell.
    expect(weekRows.filter((t) => Math.abs(new Date(t.endsAt).getTime() - new Date(t.startsAt).getTime() - 7.5 * 3600_000) < 60_000).length).toBeLessThanOrEqual(1);
  });
});

describe("createShift atomicity", () => {
  beforeEach(() => jar.clear());

  it("does not leave an orphan draft when the assignee is ineligible", async () => {
    signInAs("usr_maya", "org_northwind");
    const before = (state().shiftDemands ?? []).length;
    const res = await createShift({
      workplaceId: "wp_northwind_sydney",
      workplaceLabel: "Sydney CBD",
      roleTitle: "Retail Team Member",
      date: "2026-11-10",
      startMinutes: 9 * 60,
      endMinutes: 17 * 60,
      requiredHeadcount: 1,
      requiredSkills: [],
      employeeId: "emp_does_not_exist",
    });
    expect(res.ok).toBe(false);
    expect((state().shiftDemands ?? []).length).toBe(before);
  });
});
