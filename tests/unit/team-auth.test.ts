import { describe, expect, it } from "vitest";
import {
  canAccessRoom,
  canUseTeamChat,
  directRoomKey,
  teamPeople,
  type TeamAuthSnapshot,
} from "@/lib/chat/team-auth";
import type { TeamConversation } from "@/lib/domain/workforce";

function snap(overrides: Partial<TeamAuthSnapshot> = {}): TeamAuthSnapshot {
  return {
    members: [{ orgId: "org_1", userId: "mgr_1" }],
    employees: [
      {
        orgId: "org_1",
        userId: "emp_a",
        status: "active",
        workplaceIds: ["wp_1"],
        fullName: "Ana",
        roleTitle: "Barista",
      },
      {
        orgId: "org_1",
        userId: "emp_b",
        status: "active",
        workplaceIds: ["wp_1"],
        fullName: "Bo",
        roleTitle: "Barista",
      },
      {
        orgId: "org_1",
        userId: "emp_other_site",
        status: "active",
        workplaceIds: ["wp_2"],
        fullName: "Cy",
        roleTitle: "Cook",
      },
      {
        orgId: "org_1",
        userId: "emp_ended",
        status: "ended",
        workplaceIds: ["wp_1"],
        fullName: "Dee",
        roleTitle: "Barista",
      },
    ],
    users: [
      { id: "mgr_1", name: "Maya" },
      { id: "emp_a", name: "Ana" },
    ],
    ...overrides,
  };
}

function room(overrides: Partial<TeamConversation> = {}): TeamConversation {
  return {
    id: "tch_1",
    orgId: "org_1",
    kind: "direct",
    memberUserIds: ["emp_a", "emp_b"],
    messages: [],
    lastReadBy: {},
    createdAt: "2026-11-01T00:00:00.000Z",
    updatedAt: "2026-11-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("team-auth snapshot helpers", () => {
  it("grants team chat from membership or active employment only", () => {
    const s = snap();
    expect(canUseTeamChat(s, "org_1", "mgr_1")).toBe(true);
    expect(canUseTeamChat(s, "org_1", "emp_a")).toBe(true);
    expect(canUseTeamChat(s, "org_1", "emp_ended")).toBe(false);
    expect(canUseTeamChat(s, "org_1", "stranger")).toBe(false);
  });

  it("revokes workplace rooms after site transfer; managers stay", () => {
    const s = snap();
    const workplace = room({
      kind: "workplace",
      workplaceId: "wp_1",
      memberUserIds: ["emp_a", "emp_other_site", "mgr_1"],
    });
    expect(canAccessRoom(s, workplace, "emp_a")).toBe(true);
    expect(canAccessRoom(s, workplace, "emp_other_site")).toBe(false);
    expect(canAccessRoom(s, workplace, "mgr_1")).toBe(true);
  });

  it("lists coworkers who share a workplace; managers see all active staff", () => {
    const s = snap();
    const asEmployee = teamPeople(s, "org_1", "emp_a").map((p) => p.userId);
    expect(asEmployee).toContain("emp_b");
    expect(asEmployee).not.toContain("emp_other_site");
    expect(asEmployee).toContain("mgr_1");

    const asManager = teamPeople(s, "org_1", "mgr_1").map((p) => p.userId);
    expect(asManager).toContain("emp_other_site");
    expect(asManager).not.toContain("emp_ended");
  });

  it("builds a stable direct room key", () => {
    expect(directRoomKey("org_1", "b", "a")).toBe(directRoomKey("org_1", "a", "b"));
  });
});
