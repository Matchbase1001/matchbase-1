import { describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [], get: () => undefined }), headers: async () => ({ get: () => null }) }));

import { canPublishPublicly, verificationStatus } from "@/lib/abn/legitimacy";
import { mapOrganisation } from "@/server/auth/supabase-context";

const row = {
  id: "org_live",
  name: "Down Under Korea",
  slug: "duk",
  settings: {},
  created_at: "2026-12-01T00:00:00.000Z",
  verification_status: "business_verified",
  verification_source: "abr",
  verification_checked_at: "2026-12-10T00:00:00.000Z",
  verification_summary: { reason: null, checkedAbn: "17697291642", abr: { result: "active" } },
};

describe("live organisation rows", () => {
  it("carry the verification columns into the app, so a verified business can publish", () => {
    const org = mapOrganisation(row);
    expect(verificationStatus(org)).toBe("business_verified");
    expect(canPublishPublicly(org)).toBe(true);
    expect(org.verification?.checkedAbn).toBe("17697291642");
    expect(org.verification).not.toHaveProperty("reason");
  });

  it("stay unverified until the database says otherwise", () => {
    const org = mapOrganisation({ ...row, verification_status: "unverified", verification_summary: {} });
    expect(canPublishPublicly(org)).toBe(false);
  });
});
