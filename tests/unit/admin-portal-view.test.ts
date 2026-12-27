import { describe, expect, it } from "vitest";
import { canRestoreListing, identityLabel, isAdminAccount, kindLabel, pageOf, userKinds } from "@/lib/admin-portal/view";
import type { Candidate, Job, Organisation, OrgMember, User } from "@/lib/domain/types";

const user = (overrides: Partial<User> = {}): User => ({
  id: "usr_1",
  email: "a@example.com",
  name: "A",
  createdAt: "2026-01-01T00:00:00.000Z",
  isDemo: false,
  ...overrides,
});

describe("admin portal view", () => {
  it("pages a list", () => {
    const page = pageOf(Array.from({ length: 21 }, (_, index) => index + 1), 2);
    expect(page.rows).toEqual([21]);
    expect(page.pages).toBe(2);
  });

  it("derives candidate and employer from existing records", () => {
    const kinds = userKinds(
      user({ candidateId: "can_1" }),
      [{ id: "can_1", userId: "usr_1" } as Candidate],
      [{ userId: "usr_1", orgId: "org_1" } as OrgMember],
    );
    expect(kinds).toEqual(["candidate", "employer"]);
  });

  it("calls only the sole portal admin account Admin", () => {
    const admin = user({ email: "admin@matchbase.com.au", platformRole: "portal_admin" });
    expect(isAdminAccount(admin)).toBe(true);
    expect(userKinds(admin, [], [])).toEqual(["admin"]);
    expect(kindLabel("admin")).toBe("Admin");
    expect(isAdminAccount(user({ email: "other@matchbase.com.au", platformRole: "portal_admin" }))).toBe(false);
    expect(userKinds(user({ email: "admin@matchbase.com.au", platformRole: "platform_admin" }), [], [])).toEqual([]);
    expect(isAdminAccount(user({ email: "admin@matchbase.demo", platformRole: "portal_admin" }))).toBe(false);
  });

  it("calls identity verified only when the provider recorded a pass", () => {
    expect(identityLabel({ identityVerification: { status: "verified", providerId: "manual_review" } } as Candidate)).toBe("Not verified");
    expect(identityLabel({ identityVerification: { status: "verified", providerId: "provider_1" } } as Candidate)).toBe("Identity verified");
  });

  it("restores a paused listing only when the business can publish", () => {
    const job = { status: "paused" } as Job;
    expect(canRestoreListing({ suspendedAt: "2026-01-01T00:00:00.000Z" } as Organisation, job).ok).toBe(false);
    expect(canRestoreListing({ verification: { status: "unverified" } } as Organisation, job).ok).toBe(false);
    expect(canRestoreListing({ verification: { status: "business_verified" } } as Organisation, job).ok).toBe(true);
  });
});
