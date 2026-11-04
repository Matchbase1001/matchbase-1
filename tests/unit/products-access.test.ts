import { describe, expect, it } from "vitest";
import {
  memberHasHiringAccess,
  memberHasTeamsManageAccess,
  orgProductEntitlements,
  productsAvailableToMember,
  resolvePreferredProduct,
} from "@/lib/products/access";

describe("product entitlements", () => {
  it("defaults both products on when settings omit enabledProducts", () => {
    expect(orgProductEntitlements({ settings: { defaultCurrency: "AUD", timezone: "Australia/Sydney", clarificationAutopilot: false, clarificationResponseDays: 3, clarificationMaxReminders: 1, pipelineStages: [] } })).toEqual({
      hiring: true,
      teams: true,
    });
  });

  it("honours explicit product disable without inventing SKUs", () => {
    expect(
      orgProductEntitlements({
        settings: {
          defaultCurrency: "AUD",
          timezone: "Australia/Sydney",
          clarificationAutopilot: false,
          clarificationResponseDays: 3,
          clarificationMaxReminders: 1,
          pipelineStages: [],
          enabledProducts: { hiring: true, teams: false },
        },
      }),
    ).toEqual({ hiring: true, teams: false });
  });

  it("separates hiring vs teams manage by permission", () => {
    expect(memberHasHiringAccess(["applications:view", "jobs:edit"])).toBe(true);
    expect(memberHasTeamsManageAccess(["applications:view", "jobs:edit"])).toBe(false);
    expect(memberHasTeamsManageAccess(["roster:view", "timesheets:approve"])).toBe(true);
    expect(memberHasHiringAccess(["roster:view"])).toBe(false);
  });

  it("intersects org entitlements with member permissions", () => {
    expect(
      productsAvailableToMember({
        entitlements: { hiring: true, teams: true },
        permissions: ["applications:view"],
      }),
    ).toEqual(["hiring"]);
    expect(
      productsAvailableToMember({
        entitlements: { hiring: false, teams: true },
        permissions: ["applications:view", "roster:view"],
      }),
    ).toEqual(["teams"]);
  });

  it("resolves stored preference only when still valid", () => {
    expect(resolvePreferredProduct(["hiring", "teams"], "teams")).toBe("teams");
    expect(resolvePreferredProduct(["hiring"], "teams")).toBe("hiring");
    expect(resolvePreferredProduct([], "hiring")).toBeNull();
  });
});
