import { describe, expect, it } from "vitest";
import { locationsWithin, memberSeesJob, resolveAccess } from "@/lib/access/member-access";
import { applyAttempt, PASSCODE_MAX_FAILURES } from "@/lib/access/passcode-policy";
import { ALL_PERMISSIONS, FULL_ACCESS_PERMISSIONS } from "@/lib/access/permissions";
import type { Job, OrgMember, PermissionSet } from "@/lib/domain/types";
import { encodeUnlock, unlockValidFor } from "@/server/auth/passcode";
import { verifyPassword } from "@/server/auth/password";
import { DEMO_IDS, seedDemoState } from "@/server/demo/seed";

const set = (over: Partial<PermissionSet>): PermissionSet => ({
  id: "ps_1",
  orgId: "org_a",
  name: "Recruiter + Billing",
  description: "",
  level: "enhanced",
  permissions: ["applications:view", "billing:manage"],
  assignedJobsOnly: false,
  createdAt: "2026-10-01T00:00:00Z",
  ...over,
});

const member = (over: Partial<OrgMember>): OrgMember => ({ id: "mem_1", orgId: "org_a", userId: "usr_1", role: "recruiter", title: "", assignedJobIds: [], joinedAt: "2026-10-01T00:00:00Z", ...over });

const job = (id: string, city: string) => ({ id, location: { city } }) as Pick<Job, "id" | "location">;

describe("member access", () => {
  it("gives the account owner every permission regardless of set", () => {
    const a = resolveAccess(member({ role: "owner", permissionSetId: "ps_1" }), [set({})]);
    expect(a.isOwner).toBe(true);
    expect(a.permissions).toEqual(ALL_PERMISSIONS);
    expect(a.authorisedRepresentative).toBe(true);
  });

  it("uses the member's permission set, so two people can have different billing access", () => {
    const sets = [set({}), set({ id: "ps_2", name: "Recruiter", permissions: ["applications:view"] })];
    expect(resolveAccess(member({ permissionSetId: "ps_1" }), sets).permissions).toContain("billing:manage");
    expect(resolveAccess(member({ permissionSetId: "ps_2" }), sets).permissions).not.toContain("billing:manage");
  });

  it("ignores permission sets from another organisation", () => {
    const a = resolveAccess(member({ permissionSetId: "ps_1", role: "hiring_manager" }), [set({ orgId: "org_b" })]);
    expect(a.permissions).not.toContain("billing:manage");
    expect(a.assignedJobsOnly).toBe(true);
  });

  it("makes Full access members authorised representatives", () => {
    const a = resolveAccess(member({ permissionSetId: "ps_1", authorisedRepresentative: false }), [set({ permissions: FULL_ACCESS_PERMISSIONS })]);
    expect(a.fullAccess).toBe(true);
    expect(a.authorisedRepresentative).toBe(true);
  });

  it("limits jobs by assignment and location", () => {
    const sets = [set({ assignedJobsOnly: true })];
    const m = member({ permissionSetId: "ps_1", assignedJobIds: ["job_1", "job_3"], locations: ["Sydney"] });
    const a = resolveAccess(m, sets);
    expect(memberSeesJob(a, m, job("job_1", "Sydney"))).toBe(true);
    expect(memberSeesJob(a, m, job("job_2", "Sydney"))).toBe(false);
    expect(memberSeesJob(a, m, job("job_3", "Melbourne"))).toBe(false);
  });

  it("only lets people hand out locations they have", () => {
    expect(locationsWithin("all", ["Sydney"])).toBe(true);
    expect(locationsWithin(["Sydney"], ["Sydney"])).toBe(true);
    expect(locationsWithin(["Sydney"], ["Melbourne"])).toBe(false);
    expect(locationsWithin(["Sydney"], "all")).toBe(false);
  });
});

describe("personal passcodes", () => {
  const now = new Date("2026-10-13T10:00:00Z");

  it("locks for 15 minutes after five wrong tries", () => {
    let state = {};
    for (let i = 1; i < PASSCODE_MAX_FAILURES; i++) {
      const r = applyAttempt(state, false, now);
      expect(r.outcome).toBe("wrong");
      expect(r.attemptsLeft).toBe(PASSCODE_MAX_FAILURES - i);
      state = r.next;
    }
    const locked = applyAttempt(state, false, now);
    expect(locked.outcome).toBe("locked");
    expect(applyAttempt(locked.next, true, new Date(now.getTime() + 14 * 60_000)).outcome).toBe("locked");
    expect(applyAttempt(locked.next, true, new Date(now.getTime() + 16 * 60_000)).outcome).toBe("unlocked");
  });

  it("a correct passcode resets the failure count", () => {
    expect(applyAttempt({ passcodeFailures: 3 }, true, now).next.passcodeFailures).toBe(0);
  });

  it("unlocks only for the same member, passcode version and 15 minutes", () => {
    const m = member({ passcodeHash: "x", passcodeUpdatedAt: "v1" });
    const exp = Math.floor(Date.now() / 1000) + 900;
    const token = encodeUnlock({ mid: m.id, v: "v1", exp });
    expect(unlockValidFor(m, token)).toBe(true);
    expect(unlockValidFor({ ...m, id: "mem_2" }, token)).toBe(false);
    expect(unlockValidFor({ ...m, passcodeUpdatedAt: "v2" }, token)).toBe(false);
    expect(unlockValidFor(m, token, (exp + 1) * 1000)).toBe(false);
    expect(unlockValidFor(m, `${token.split(".")[0]}.forged`)).toBe(false);
  });
});

describe("demo data", () => {
  const state = seedDemoState(new Date("2026-10-11T10:00:00Z"));
  const northwind = (userId: string) => state.members.find((m) => m.orgId === DEMO_IDS.northwind && m.userId === userId)!;

  it("puts every member on the permission set matching their old role", () => {
    const daniel = resolveAccess(northwind(DEMO_IDS.daniel), state.permissionSets);
    const priya = resolveAccess(northwind(DEMO_IDS.priya), state.permissionSets);
    expect(daniel.label).toBe("Recruiter");
    expect(daniel.permissions).not.toContain("billing:manage");
    expect(priya.label).toBe("Hiring manager");
    expect(priya.assignedJobsOnly).toBe(true);
    expect(resolveAccess(northwind(DEMO_IDS.maya), state.permissionSets).isOwner).toBe(true);
    expect(state.members.every((m) => m.role === "owner" || m.permissionSetId)).toBe(true);
  });

  it("gives the Northwind demo team hashed personal passcodes", () => {
    const maya = northwind(DEMO_IDS.maya);
    expect(maya.passcodeHash).toMatch(/^scrypt\$/);
    expect(verifyPassword("1234", maya.passcodeHash!)).toBe(true);
    expect(JSON.stringify(state)).not.toContain('"1234"');
  });
});
