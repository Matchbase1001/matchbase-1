import { describe, expect, it, vi } from "vitest";
import { canAccessRoom, teamPeople, visibleTeamConversations } from "@/server/services/team-chat";
import { autoApplyCapCheck, autoApplyUsage } from "@/server/services/auto-apply";
import { buildRosterDraft } from "@/lib/workforce/roster-builder";
import { internalOption, weeklyCommittedMinutes } from "@/lib/workforce/coverage";
import { homeFor } from "@/server/auth/session";
import { emptyAvailability, hm } from "@/lib/domain/time";
import { zonedTimeToUtc } from "@/lib/workforce/intervals";
import { db } from "@/server/demo/store";
import type { DemoState } from "@/server/demo/state";
import type { AutoApplyPolicy, Employee, ShiftDemand, TeamConversation } from "@/lib/domain/workforce";

vi.mock("next/headers", () => ({
  headers: async () => ({ get: () => null }),
  cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Error(`redirect:${url}`); }, notFound: () => { throw new Error("notFound"); } }));

const state = () => db() as DemoState;
const TZ = "Australia/Sydney";
const at = "2026-01-01T00:00:00.000Z";

function emp(over: Partial<Employee>): Employee {
  return {
    id: "e1", orgId: "org_x", fullName: "Test Person", email: "t@x.demo", workplaceIds: ["wp_a"],
    roleTitle: "Retail Team Member", skills: ["Customer service"], qualifications: [], employmentTypes: ["casual"],
    startDate: "2026-01-01", status: "active", availability: emptyAvailability(TZ), leave: [], maxWeeklyHours: 38,
    rulesVerified: true, version: 1, createdAt: at, updatedAt: at, ...over,
  } as Employee;
}

describe("team chat scope (defects 1-3)", () => {
  const room = (over: Partial<TeamConversation>): TeamConversation => ({ id: "r1", orgId: "org_northwind", kind: "workplace", workplaceId: "wp_a", memberUserIds: ["u_ana", "u_bo"], messages: [], lastReadBy: {}, createdAt: at, updatedAt: at, ...over });

  it("a workplace transfer revokes the old site's room immediately", () => {
    const s = state();
    s.employees ??= [];
    s.employees.push(emp({ id: "e_ana", orgId: "org_northwind", userId: "u_ana", workplaceIds: ["wp_b"] }));
    // Ana transferred to wp_b; the wp_a room must no longer be visible/accessible.
    expect(canAccessRoom(s, room({}), "u_ana")).toBe(false);
    expect(visibleTeamConversations(s, "u_ana").some((c) => c.id === "r1")).toBe(false);
  });

  it("ended employment revokes room access (and therefore previews)", () => {
    const s = state();
    s.employees ??= [];
    s.employees.push(emp({ id: "e_bo", orgId: "org_northwind", userId: "u_bo", status: "ended" }));
    expect(canAccessRoom(s, room({ kind: "direct" }), "u_bo")).toBe(false);
  });

  it("coworker DMs require a shared workplace; managers are reachable by all", () => {
    const s = state();
    s.employees ??= [];
    s.employees.push(
      emp({ id: "e_a", orgId: "org_northwind", userId: "u_a", workplaceIds: ["wp_a"] }),
      emp({ id: "e_b", orgId: "org_northwind", userId: "u_b", workplaceIds: ["wp_a"] }),
      emp({ id: "e_c", orgId: "org_northwind", userId: "u_c", workplaceIds: ["wp_other_site"] }),
    );
    const people = teamPeople(s, "org_northwind", "u_a").map((p) => p.userId);
    expect(people).toContain("u_b");
    expect(people).not.toContain("u_c");
  });
});

describe("auto-apply caps are durable (defect 4)", () => {
  const policy = (over: Partial<AutoApplyPolicy>): AutoApplyPolicy => ({
    id: "p1", candidateId: "cand1", version: 1, enabled: true, autoSubmitAuthorised: true, threshold: 90,
    roleKeywords: [], suburbs: [], employmentTypes: [], blockedOrgIds: [], dailyCap: 1, weeklyCap: 1, createdAt: at, updatedAt: at, ...over,
  });
  function sWithSent(daysAgoList: string[]) {
    const s = state();
    s.applications = daysAgoList.map((d, i) => ({
      id: `a${i}`, orgId: "o", jobId: `j${i}`, candidateId: "cand1", source: "auto_apply_policy", stage: "screening",
      stageHistory: [], facts: {}, answers: {}, documents: [], notes: [], markedForReview: false, appliedAt: d, updatedAt: d,
    })) as never;
    return s;
  }
  it("counts sent applications, so a second refresh cannot send again", () => {
    const s = sWithSent(["2026-10-20T01:00:00.000Z"]);
    expect(autoApplyUsage(s, "cand1", "2026-10-20T12:00:00.000Z")).toEqual({ today: 1, week: 1 });
    expect(autoApplyCapCheck(s, policy({}), "cand1", "2026-10-20T12:00:00.000Z").ok).toBe(false);
  });
  it("weekly cap blocks even when today's count is zero", () => {
    const s = sWithSent(["2026-10-19T01:00:00.000Z"]); // Monday 2026-10-19
    const check = autoApplyCapCheck(s, policy({ dailyCap: 5, weeklyCap: 1 }), "cand1", "2026-10-20T12:00:00.000Z");
    expect(check.ok).toBe(false);
    if (!check.ok) expect(check.reason).toMatch(/weekly/i);
  });
  it("manual (non-assistant) applications never consume assistant caps", () => {
    const s = sWithSent([]);
    s.applications.push({ id: "m1", orgId: "o", jobId: "jx", candidateId: "cand1", source: "hosted_form", stage: "screening", stageHistory: [], facts: {}, answers: {}, documents: [], notes: [], markedForReview: false, appliedAt: "2026-10-20T01:00:00.000Z", updatedAt: "2026-10-20T01:00:00.000Z" } as never);
    expect(autoApplyCapCheck(s, policy({}), "cand1", "2026-10-20T12:00:00.000Z").ok).toBe(true);
  });
});

describe("roster drafting and confirmation hard rules (defects 5-6)", () => {
  const sat = (min: number) => zonedTimeToUtc("2026-10-24", min, TZ).toISOString();
  const shift = (over: Partial<ShiftDemand> = {}): ShiftDemand => ({
    id: "s1", orgId: "org_x", workplaceId: "wp_a", workplaceLabel: "Site A", roleTitle: "Retail Team Member",
    requiredSkills: ["Customer service"], preferredSkills: [], requiredQualifications: [],
    startsAt: sat(hm(9)), endsAt: sat(hm(17)), timezone: TZ, requiredHeadcount: 1, breaks: [], status: "published",
    revision: 1, createdBy: "mgr", createdAt: at, updatedAt: at, ...over,
  });
  const available = (from: number, to: number) => {
    const av = emptyAvailability(TZ);
    av.days.sat = { status: "available", blocks: [{ start: from, end: to }] };
    return av;
  };

  it("proposes only the real residual (1-5), never the full 9-5, when mornings are covered", () => {
    const morning = emp({ id: "e_morning", fullName: "Morning Person", availability: available(hm(9), hm(13)) });
    const afternoon = emp({ id: "e_afternoon", fullName: "Afternoon Person", availability: available(hm(9), hm(17)) });
    const result = buildRosterDraft({
      demands: [shift()],
      employees: [afternoon],
      assignments: [{ employeeId: morning.id, shiftId: "s1", startsAt: sat(hm(9)), endsAt: sat(hm(13)), status: "confirmed" }],
    });
    expect(result.proposals).toHaveLength(1);
    expect(result.proposals[0]!.startsAt).toBe(sat(hm(13)));
    expect(result.proposals[0]!.endsAt).toBe(sat(hm(17)));
    expect(result.uncovered).toHaveLength(0);
  });

  it("an 8h shift is not eligible against a 1h configured weekly maximum", () => {
    const e = emp({ id: "e_max", maxWeeklyHours: 1, availability: available(hm(9), hm(17)) });
    const opt = internalOption(e, shift(), []);
    expect(opt.status).toBe("unavailable");
    expect(opt.codes).toContain("weekly_max");
  });

  it("committed hours in the same local week count toward the maximum", () => {
    const e = emp({ id: "e_max2", maxWeeklyHours: 10, availability: available(hm(9), hm(17)) });
    const committed = [{ employeeId: e.id, shiftId: "other_shift", startsAt: sat(hm(9)), endsAt: sat(hm(13)), status: "confirmed" }];
    expect(weeklyCommittedMinutes(e.id, shift(), committed)).toBe(240);
    const opt = internalOption(e, shift(), committed);
    expect(opt.codes).toContain("weekly_max"); // 4h committed + 8h covered > 10h max
  });
});

describe("imported employee landing (defect 7)", () => {
  it("an employee-only user lands on My work, not signup", () => {
    const s = state();
    // Unique email so consolidateDuplicateEmployees cannot absorb this card into
    // earlier fixture rows that share the default emp() email.
    if (!s.users.some((u) => u.id === "usr_imported_only")) {
      s.users.push({ id: "usr_imported_only", name: "Imported Worker", email: "imported@x.demo" } as never);
    }
    s.employees ??= [];
    s.employees = s.employees.filter((e) => e.userId !== "usr_imported_only" && e.id !== "e_imp");
    s.employees.push(
      emp({
        id: "e_imp",
        orgId: "org_northwind",
        userId: "usr_imported_only",
        email: "imported-only@x.demo",
        status: "active",
      }),
    );
    const user = s.users.find((u) => u.id === "usr_imported_only")!;
    // Product entry for employed people is Teams; /app/teams then routes to My work.
    expect(homeFor(user as never)).toBe("/app/teams");
  });

  it("a job seeker who is also on a team opens Teams instead of Hiring", () => {
    const s = state();
    const user = s.users.find((u) => u.id === "usr_sam");
    expect(user?.candidateId).toBeTruthy();
    s.employees ??= [];
    s.employees = s.employees.filter((e) => e.userId !== "usr_sam" && e.candidateId !== user!.candidateId && e.id !== "e_sam_team");
    expect(homeFor(user as never)).toBe("/candidate/dashboard");
    s.employees.push(
      emp({
        id: "e_sam_team",
        orgId: "org_hybe",
        userId: "usr_sam",
        candidateId: user!.candidateId,
        email: "jonah.kim@example.demo",
        status: "onboarding",
      }),
    );
    expect(homeFor(user as never)).toBe("/app/teams");
  });
});
