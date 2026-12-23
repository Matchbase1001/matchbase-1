import { describe, expect, it } from "vitest";
import { decodeWorkspaceInviteToken, encodeWorkspaceInviteToken } from "@/lib/workforce/workspace-invite-token";
import { applicationReturnPath } from "@/lib/jobs/public-link";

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
});
