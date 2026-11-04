import { describe, expect, it } from "vitest";
import {
  BUILT_IN_SETS,
  ROLE_PERMISSIONS,
  WORKPLACE_MANAGER_PERMISSIONS,
} from "@/lib/access/permissions";
import { HISTORICAL_BUILT_IN_PERMISSIONS_V1 } from "@/lib/access/permission-set-history";
import {
  applyAccessReviewDecision,
  reconcileBuiltInPermissionSets,
} from "@/lib/access/reconcile-built-in-sets";
import { resolveAccess } from "@/lib/access/member-access";
import type { OrgMember, PermissionSet } from "@/lib/domain/types";

const id = (orgId: string, key: string) => `pset_${orgId}_${key}`;
let n = 0;
const newId = () => `arev_${++n}`;

function set(over: Partial<PermissionSet> & Pick<PermissionSet, "builtIn" | "permissions">): PermissionSet {
  const key = over.builtIn!;
  return {
    id: over.id ?? id("org_a", key),
    orgId: "org_a",
    name: over.name ?? key,
    description: over.description ?? "",
    level: "standard",
    assignedJobsOnly: over.assignedJobsOnly ?? BUILT_IN_SETS[key].assignedJobsOnly,
    createdAt: "2026-01-01T00:00:00.000Z",
    ...over,
  };
}

describe("reconcileBuiltInPermissionSets", () => {
  it("narrows untouched historical recruiter and hiring_manager defaults", () => {
    const { sets, result } = reconcileBuiltInPermissionSets({
      orgId: "org_a",
      sets: [
        set({
          builtIn: "recruiter",
          permissions: [...HISTORICAL_BUILT_IN_PERMISSIONS_V1.recruiter.permissions],
        }),
        set({
          builtIn: "hiring_manager",
          permissions: [...HISTORICAL_BUILT_IN_PERMISSIONS_V1.hiring_manager.permissions],
          assignedJobsOnly: true,
        }),
      ],
      newId,
      builtInSetId: id,
    });
    const recruiter = sets.find((s) => s.builtIn === "recruiter")!;
    const hm = sets.find((s) => s.builtIn === "hiring_manager")!;
    expect(recruiter.permissions).not.toContain("roster:edit");
    expect(recruiter.permissions).not.toContain("timesheets:create");
    expect(recruiter.permissions).toEqual([...ROLE_PERMISSIONS.recruiter]);
    expect(hm.permissions).not.toContain("timesheets:approve");
    expect(hm.permissions).not.toContain("roster:view");
    expect(result.updatedSetIds.length).toBeGreaterThanOrEqual(2);
  });

  it("updates workplace_manager to documented policy without offboard/publish", () => {
    const { sets } = reconcileBuiltInPermissionSets({
      orgId: "org_a",
      sets: [
        set({
          builtIn: "workplace_manager",
          permissions: [...HISTORICAL_BUILT_IN_PERMISSIONS_V1.workplace_manager.permissions],
        }),
      ],
      newId,
      builtInSetId: id,
    });
    const wm = sets.find((s) => s.builtIn === "workplace_manager")!;
    expect(wm.permissions).toEqual([...WORKPLACE_MANAGER_PERMISSIONS]);
    expect(wm.permissions).not.toContain("employees:offboard");
    expect(wm.permissions).not.toContain("roster:publish");
  });

  it("preserves deliberate customisation via owner review — does not claim migrated", () => {
    const customPerms = [...ROLE_PERMISSIONS.recruiter, "roster:edit" as const];
    const { sets, result } = reconcileBuiltInPermissionSets({
      orgId: "org_a",
      sets: [set({ builtIn: "recruiter", permissions: customPerms })],
      newId,
      builtInSetId: id,
    });
    const recruiter = sets.find((s) => s.builtIn === "recruiter")!;
    expect(recruiter.permissions).toContain("roster:edit");
    expect(result.reviewItems.some((r) => r.status === "pending_owner_review")).toBe(true);
    expect(result.summary.some((s) => /not claimed migrated|review/i.test(s))).toBe(true);
  });

  it("creates missing payroll presets", () => {
    const { sets, result } = reconcileBuiltInPermissionSets({
      orgId: "org_a",
      sets: [],
      newId,
      builtInSetId: id,
    });
    expect(sets.some((s) => s.builtIn === "payroll_operator")).toBe(true);
    expect(sets.some((s) => s.builtIn === "payroll_approver")).toBe(true);
    expect(sets.some((s) => s.builtIn === "payroll_desk")).toBe(true);
    expect(result.createdSetIds.length).toBeGreaterThanOrEqual(3);
  });

  it("re-running produces no duplicate review items or permission churn", () => {
    const first = reconcileBuiltInPermissionSets({
      orgId: "org_a",
      sets: [
        set({
          builtIn: "recruiter",
          permissions: [...HISTORICAL_BUILT_IN_PERMISSIONS_V1.recruiter.permissions],
        }),
      ],
      newId,
      builtInSetId: id,
    });
    const second = reconcileBuiltInPermissionSets({
      orgId: "org_a",
      sets: first.sets,
      existingReviews: first.result.reviewItems,
      newId,
      builtInSetId: id,
    });
    expect(second.result.updatedSetIds).toEqual([]);
    expect(second.result.reviewItems.filter((r) => r.status === "pending_owner_review")).toHaveLength(
      first.result.reviewItems.filter((r) => r.status === "pending_owner_review").length,
    );
  });

  it("owner accepting proposed updates the set", () => {
    const { sets, result } = reconcileBuiltInPermissionSets({
      orgId: "org_a",
      sets: [set({ builtIn: "recruiter", permissions: [...ROLE_PERMISSIONS.recruiter, "roster:edit"] })],
      newId,
      builtInSetId: id,
    });
    const item = result.reviewItems.find((r) => r.status === "pending_owner_review")!;
    const applied = applyAccessReviewDecision(sets, item, { kind: "accepted_proposed" });
    const recruiter = applied.sets.find((s) => s.builtIn === "recruiter")!;
    expect(recruiter.permissions).not.toContain("roster:edit");
    expect(applied.item.status).toBe("accepted_proposed");
  });

  it("accepting proposed removes the privilege from members still on that set", () => {
    const { sets, result } = reconcileBuiltInPermissionSets({
      orgId: "org_a",
      sets: [set({ builtIn: "recruiter", permissions: [...ROLE_PERMISSIONS.recruiter, "roster:edit"] })],
      newId,
      builtInSetId: id,
    });
    const item = result.reviewItems.find((r) => r.status === "pending_owner_review")!;
    const recruiterSet = sets.find((s) => s.builtIn === "recruiter")!;
    const member: OrgMember = {
      id: "mem_recruiter",
      orgId: "org_a",
      userId: "usr_recruiter",
      role: "recruiter",
      title: "Recruiter",
      permissionSetId: recruiterSet.id,
      assignedJobIds: [],
      locations: "all",
      joinedAt: "2026-01-01T00:00:00.000Z",
    };
    expect(resolveAccess(member, sets).permissions).toContain("roster:edit");

    const applied = applyAccessReviewDecision(sets, item, { kind: "accepted_proposed" });
    const after = resolveAccess(member, applied.sets);
    expect(after.permissions).not.toContain("roster:edit");
    expect(after.permissions).toEqual(expect.arrayContaining([...ROLE_PERMISSIONS.recruiter]));
  });
});
