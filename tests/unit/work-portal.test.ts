import { describe, expect, it } from "vitest";
import { hasActiveTeamMembership, hasWorkPortalMembership } from "@/lib/products/routing";

describe("work portal access", () => {
  it("lets a new starter and a former worker open My work without live team access", () => {
    expect(hasWorkPortalMembership(["onboarding"])).toBe(true);
    expect(hasWorkPortalMembership(["pending"])).toBe(true);
    expect(hasWorkPortalMembership(["ended"])).toBe(true);
    expect(hasActiveTeamMembership(["onboarding"])).toBe(false);
    expect(hasActiveTeamMembership(["ended"])).toBe(false);
  });

  it("keeps a person with no employment out of My work", () => {
    expect(hasWorkPortalMembership([])).toBe(false);
    expect(hasWorkPortalMembership(["invited"])).toBe(false);
  });

  it("keeps live team access for an active employment among several", () => {
    expect(hasActiveTeamMembership(["ended", "active"])).toBe(true);
    expect(hasWorkPortalMembership(["ended", "active"])).toBe(true);
  });
});
