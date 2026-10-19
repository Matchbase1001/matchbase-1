import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { completePasswordReset, requestPasswordReset } from "@/server/actions/password-reset";
import { verifyPassword } from "@/server/auth/password";
import { __resetPasswordResetsForTests, consumePasswordReset, issuePasswordReset, readPasswordReset } from "@/server/auth/password-reset";
import { db } from "@/server/demo/store";
import type { User } from "@/lib/domain/types";

vi.mock("next/headers", () => ({
  headers: async () => ({ get: () => null }),
  cookies: async () => ({ set: () => {}, get: () => undefined, delete: () => {} }),
}));

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));

const createdIds: string[] = [];

function addUser(email: string, withPassword = true): User {
  const state = db();
  const user: User = { id: `usr_reset_${email}`, email, name: "Reset Tester", createdAt: new Date().toISOString(), isDemo: false };
  state.users.push(user);
  if (withPassword) state.credentials.push({ userId: user.id, passwordHash: "scrypt$salt$hash" });
  createdIds.push(user.id);
  return user;
}

beforeEach(() => {
  __resetPasswordResetsForTests();
});

afterEach(() => {
  const state = db();
  const ids = new Set(createdIds.splice(0));
  state.users = state.users.filter((u) => !ids.has(u.id));
  state.credentials = state.credentials.filter((c) => !ids.has(c.userId));
  state.auditLogs = state.auditLogs.filter((a) => !ids.has(String(a.actorId)));
  vi.useRealTimers();
});

describe("password reset links", () => {
  it("replaces an unused link and accepts it only once", () => {
    const first = issuePasswordReset("usr_a", "seeker");
    const second = issuePasswordReset("usr_a", "employer");
    expect(readPasswordReset(first)).toBeNull();
    expect(readPasswordReset(second)).toEqual({ userId: "usr_a", site: "employer" });
    expect(consumePasswordReset(second)).toEqual({ userId: "usr_a", site: "employer" });
    expect(consumePasswordReset(second)).toBeNull();
  });

  it("rejects a link after 30 minutes", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-19T00:00:00Z"));
    const token = issuePasswordReset("usr_a", "seeker");
    vi.advanceTimersByTime(30 * 60_000 + 1);
    expect(readPasswordReset(token)).toBeNull();
  });
});

describe("requestPasswordReset", () => {
  it("prepares a link for an account and stays quiet when the email is unknown", async () => {
    const user = addUser("reset.known@example.com");
    const known = await requestPasswordReset(undefined, form({ email: user.email, site: "seeker" }));
    expect(known?.sent?.email).toBe(user.email);
    expect(known?.sent?.demoPath).toMatch(/^\/reset-password\//);
    const token = decodeURIComponent(known!.sent!.demoPath!.split("/").pop()!);
    expect(readPasswordReset(token)?.userId).toBe(user.id);

    const unknown = await requestPasswordReset(undefined, form({ email: "nobody.reset@example.com", site: "employer" }));
    expect(unknown).toEqual({ sent: { email: "nobody.reset@example.com", demoPath: undefined } });
  });

  it("rejects an email that is not an address", async () => {
    const result = await requestPasswordReset(undefined, form({ email: "not-an-email", site: "seeker" }));
    expect(result?.fieldErrors?.email).toBeTruthy();
    expect(result?.sent).toBeUndefined();
  });
});

describe("completePasswordReset", () => {
  it("stores a new password and returns to the sign-in page", async () => {
    const user = addUser("reset.complete@example.com");
    const token = issuePasswordReset(user.id, "seeker");
    await expect(completePasswordReset(undefined, passwordForm(token, "brand-new-password", "brand-new-password"))).rejects.toThrow("redirect:/login?reset=1");
    const cred = db().credentials.find((c) => c.userId === user.id)!;
    expect(verifyPassword("brand-new-password", cred.passwordHash)).toBe(true);
    expect(verifyPassword("matchbase-demo", cred.passwordHash)).toBe(false);
    expect(readPasswordReset(token)).toBeNull();
    expect(db().auditLogs.some((a) => a.actorId === user.id && a.action === "auth.password_reset")).toBe(true);
  });

  it("creates a password for an account that only used Google or Apple", async () => {
    const user = addUser("reset.oauth@example.com", false);
    const token = issuePasswordReset(user.id, "employer");
    await expect(completePasswordReset(undefined, passwordForm(token, "brand-new-password", "brand-new-password"))).rejects.toThrow("redirect:/employers/login?reset=1");
    const cred = db().credentials.find((c) => c.userId === user.id);
    expect(cred && verifyPassword("brand-new-password", cred.passwordHash)).toBe(true);
  });

  it("keeps the link when the new passwords do not match", async () => {
    const user = addUser("reset.mismatch@example.com");
    const token = issuePasswordReset(user.id, "seeker");
    const result = await completePasswordReset(undefined, passwordForm(token, "brand-new-password", "different-password"));
    expect(result?.fieldErrors?.confirmPassword).toBe("Passwords do not match");
    expect(readPasswordReset(token)?.userId).toBe(user.id);
  });

  it("refuses a link that was already used", async () => {
    const user = addUser("reset.used@example.com");
    const token = issuePasswordReset(user.id, "seeker");
    consumePasswordReset(token);
    const result = await completePasswordReset(undefined, passwordForm(token, "brand-new-password", "brand-new-password"));
    expect(result?.error).toMatch(/invalid or has expired/);
  });
});

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

function passwordForm(token: string, password: string, confirmPassword: string) {
  return form({ token, password, confirmPassword });
}
