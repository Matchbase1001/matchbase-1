import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "203.0.113.7" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

describe("public apply form bot checks", () => {
  let slug = "";
  beforeEach(async () => {
    const { db } = await import("@/server/demo/store");
    const job = db().jobs.find((j) => j.status === "open" && j.slug);
    slug = job?.slug ?? "";
    expect(slug).not.toBe("");
  });

  const form = (extra: Record<string, string>) => {
    const fd = new FormData();
    fd.set("slug", slug);
    fd.set("fullName", "Test Person");
    fd.set("email", `bot-${Math.random()}@example.com`);
    fd.set("answers", "{}");
    fd.set("consent", "on");
    for (const [k, v] of Object.entries(extra)) fd.set(k, v);
    return fd;
  };

  it("refuses a filled-in trap field without saying why", async () => {
    const { submitHostedApplication } = await import("@/server/actions/apply");
    const res = await submitHostedApplication(form({ company_website: "http://spam.example" }));
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toBe("We couldn't submit this application. Please try again.");
  });

  it("refuses a form sent faster than a person could fill it", async () => {
    const { submitHostedApplication } = await import("@/server/actions/apply");
    const res = await submitHostedApplication(form({ startedAt: String(Date.now() - 500) }));
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toMatch(/quick/i);
  });

  it("lets a normal-speed form past the bot checks", async () => {
    const { submitHostedApplication } = await import("@/server/actions/apply");
    const res = await submitHostedApplication(form({ startedAt: String(Date.now() - 60_000) }));
    if (!res.ok) expect(res.error).not.toMatch(/quick|couldn't submit|verify you're human|Too many/i);
  });
});

describe("shared rate limit", () => {
  it("falls back to this server's count in demo mode", async () => {
    const { sharedRateLimit } = await import("@/server/util/shared-rate-limit");
    const key = `test:${Math.random()}`;
    expect(await sharedRateLimit(key, 2, 60_000)).toBe(true);
    expect(await sharedRateLimit(key, 2, 60_000)).toBe(true);
    expect(await sharedRateLimit(key, 2, 60_000)).toBe(false);
  });
});

describe("human check", () => {
  it("passes when Turnstile isn't set up", async () => {
    const { verifyHumanToken } = await import("@/server/util/human-check");
    expect(await verifyHumanToken("", "203.0.113.7")).toBe(true);
  });
});
