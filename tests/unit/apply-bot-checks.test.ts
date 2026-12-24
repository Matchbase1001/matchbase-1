import { describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

describe("applying needs an account", () => {
  it("refuses an application from someone who isn't signed in", async () => {
    const { submitHostedApplication } = await import("@/server/actions/apply");
    const fd = new FormData();
    fd.set("slug", "any-job");
    fd.set("fullName", "Sam Lee");
    fd.set("email", "sam@example.com");
    fd.set("consent", "on");
    const res = await submitHostedApplication(fd);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toMatch(/Sign up or sign in to apply/);
  });
});
