import { describe, expect, it } from "vitest";
import { verifyPassword } from "@/server/auth/password";
import { portalHome, provisionPortalAdmin, rotatePortalPassword, PORTAL_ADMIN_USER_ID } from "@/server/auth/portal-admin";
import type { DemoState } from "@/server/demo/state";
import type { User } from "@/lib/domain/types";

const TEMP = "temporary-secret";

function state(): DemoState {
  return { users: [], credentials: [] } as unknown as DemoState;
}

describe("portal admin provisioning", () => {
  it("stores a role and a hash, not the password", () => {
    const demo = state();
    expect(provisionPortalAdmin(demo, { email: "admin@example.com", password: TEMP })).toBe("created");
    const user = demo.users[0];
    expect(user?.platformRole).toBe("portal_admin");
    expect(user?.mustChangePassword).toBe(true);
    expect(user?.id).toBe(PORTAL_ADMIN_USER_ID);
    expect(JSON.stringify(demo)).not.toContain(TEMP);
    expect(verifyPassword(TEMP, demo.credentials[0]?.passwordHash ?? "")).toBe(true);
    expect(portalHome(user!)).toBe("/admin-portal/password");
  });

  it("does not grant the role to someone who already has the email", () => {
    const demo = state();
    demo.users.push({
      id: "usr_other",
      email: "admin@example.com",
      name: "Other",
      createdAt: "2026-01-01T00:00:00.000Z",
      isDemo: false,
    } satisfies User);
    expect(provisionPortalAdmin(demo, { email: "admin@example.com", password: TEMP })).toBe("email-taken");
    expect(demo.users[0]?.platformRole).toBeUndefined();
    expect(demo.credentials).toHaveLength(0);
  });

  it("leaves a changed password in place", () => {
    const demo = state();
    provisionPortalAdmin(demo, { email: "admin@example.com", password: TEMP });
    expect(rotatePortalPassword(demo, PORTAL_ADMIN_USER_ID, TEMP, "a-different-secret")).toEqual({ ok: true });
    const hash = demo.credentials[0]?.passwordHash;
    expect(provisionPortalAdmin(demo, { email: "admin@example.com", password: TEMP })).toBe("exists");
    expect(demo.credentials[0]?.passwordHash).toBe(hash);
    expect(demo.users[0]?.mustChangePassword).toBe(false);
    expect(portalHome(demo.users[0]!)).toBe("/admin-portal");
  });

  it("rejects a password change from any other account", () => {
    const demo = state();
    demo.users.push({
      id: "usr_other",
      email: "person@example.com",
      name: "Person",
      createdAt: "2026-01-01T00:00:00.000Z",
      isDemo: false,
    } satisfies User);
    expect(rotatePortalPassword(demo, "usr_other", "anything", "a-different-secret").ok).toBe(false);
  });
});
