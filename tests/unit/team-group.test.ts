import { describe, expect, it } from "vitest";
import { canAccessRoom, groupRoster, messageableTeam, type TeamAuthSnapshot } from "@/lib/chat/team-auth";
import type { TeamConversation } from "@/lib/domain/workforce";

describe("groupRoster", () => {
  it("keeps the actor and only the teammates they are allowed to add", () => {
    const roster = groupRoster("me", ["ava", "ben"], ["ava", "ben", "ava"]);
    expect(roster).toEqual({ ok: true, memberUserIds: ["me", "ava", "ben"] });
  });

  it("rejects someone who is not on the team", () => {
    const roster = groupRoster("me", ["ava", "ben"], ["ava", "outsider"]);
    expect(roster.ok).toBe(false);
  });

  it("needs at least two other teammates", () => {
    const roster = groupRoster("me", ["ava", "ben"], ["ava"]);
    expect(roster.ok).toBe(false);
  });
});

describe("messageableTeam", () => {
  const snap: TeamAuthSnapshot = {
    members: [{ orgId: "org", userId: "me" }],
    users: [{ id: "me", name: "Andy" }],
    employees: [
      { id: "e_ava", orgId: "org", status: "active", workplaceIds: ["wp"], fullName: "Ava", roleTitle: "Retail" },
      { id: "e_ended", orgId: "org", status: "ended", workplaceIds: ["wp"], fullName: "Old", roleTitle: "Retail" },
    ],
  };

  it("includes an active teammate who has no login, and skips ended people", () => {
    const people = messageableTeam(snap, "org", "me");
    expect(people).toEqual([{ id: "e_ava", name: "Ava", role: "Retail", hasLogin: false }]);
  });

  it("lets that teammate open the chat after their account is linked", () => {
    const room: TeamConversation = {
      id: "tch",
      orgId: "org",
      kind: "direct",
      memberUserIds: ["me", "e_ava"],
      messages: [],
      lastReadBy: {},
      createdAt: "2026-12-10T00:00:00.000Z",
      updatedAt: "2026-12-10T00:00:00.000Z",
    };
    const linked: TeamAuthSnapshot = {
      ...snap,
      employees: snap.employees.map((e) => (e.id === "e_ava" ? { ...e, userId: "usr_ava" } : e)),
    };
    expect(canAccessRoom(linked, room, "usr_ava")).toBe(true);
    expect(canAccessRoom(linked, room, "stranger")).toBe(false);
  });
});
