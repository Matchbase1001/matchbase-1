import { describe, expect, it } from "vitest";
import { decodeWorkspaceInviteToken, encodeWorkspaceInviteToken, newWorkspaceInviteToken } from "@/lib/workforce/workspace-invite-token";
import { applicationReturnPath } from "@/lib/jobs/public-link";
import { effectiveWorkspaceInviteStatus } from "@/server/services/workspace-invites";

describe("workspace invite tokens", () => {
  it("round-trips a signed invite and keeps the signup return path", () => {
    const token = encodeWorkspaceInviteToken({
      v: 1,
      orgId: "org_hybe",
      orgName: "Hybe Collective",
      workplaceId: "wp_melbourne",
      workplaceLabel: "BTS Pop up Melbourne",
      roleTitle: "Team member",
      message: "",
      sentBy: "usr_andy",
      createdAt: "2026-12-24T00:00:00.000Z",
    });
    expect(decodeWorkspaceInviteToken(token)).toMatchObject({
      orgId: "org_hybe",
      workplaceLabel: "BTS Pop up Melbourne",
    });
    expect(decodeWorkspaceInviteToken(`${token}x`)).toBeNull();
    expect(applicationReturnPath(`/teams/join/${token}`)).toBe(`/teams/join/${token}`);
  });

  it("creates a short random invite token", () => {
    const token = newWorkspaceInviteToken();
    expect(token).toMatch(/^[A-Za-z0-9]{10}$/);
    expect(applicationReturnPath(`/teams/join/${token}`)).toBe(`/teams/join/${token}`);
  });

  it("treats a joined invite as used even if the stored status is still pending", () => {
    expect(
      effectiveWorkspaceInviteStatus({
        id: "winv_1",
        orgId: "org_hybe",
        workplaceId: "wp_melbourne",
        token: "tok",
        roleTitle: "Team member",
        message: "",
        status: "pending",
        sentBy: "usr_andy",
        createdAt: "2026-12-24T00:00:00.000Z",
        joinedAt: "2026-12-24T01:00:00.000Z",
        version: 2,
      }),
    ).toBe("joined");
  });
});
