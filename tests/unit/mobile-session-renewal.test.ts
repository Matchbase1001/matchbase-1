import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../mobile/src/api/config", () => ({ API_BASE_URL: "https://api.test", API_URL_IS_CONFIGURED: true }));

type Reply = { status: number; body?: unknown } | "network";

async function load(replies: Record<string, Reply[]>) {
  vi.resetModules();
  const client = await import("../../mobile/src/api/client");
  const calls: string[] = [];
  globalThis.fetch = vi.fn(async (url: string) => {
    const path = String(url).replace("https://api.test/api/v1", "");
    calls.push(path);
    const r = replies[path]?.shift() ?? { status: 200, body: {} };
    if (r === "network") throw new TypeError("Network request failed");
    return new Response(JSON.stringify(r.body ?? {}), { status: r.status });
  }) as unknown as typeof fetch;
  const signedOut = vi.fn();
  const saved = vi.fn();
  client.setUnauthorizedHandler(signedOut);
  client.setSessionChangeHandler(saved);
  return { client, calls, signedOut, saved };
}

const expired = () => ({ token: "old", refreshToken: "r1", expiresAt: new Date(Date.now() - 60_000).toISOString() });

describe("app sign-in renewal", () => {
  beforeEach(() => vi.useRealTimers());
  afterEach(() => vi.restoreAllMocks());

  it("renews an expired token before the request and keeps you signed in", async () => {
    const t = await load({ "/auth/refresh": [{ status: 200, body: { token: "new", refreshToken: "r2", expiresAt: new Date(Date.now() + 3600_000).toISOString() } }] });
    t.client.setSession(expired());
    await t.client.api.get("/me");
    expect(t.calls).toEqual(["/auth/refresh", "/me"]);
    expect(t.client.getSession()?.refreshToken).toBe("r2");
    expect(t.saved).toHaveBeenCalled();
    expect(t.signedOut).not.toHaveBeenCalled();
  });

  it("does NOT sign out when the renewal can't reach the server", async () => {
    const t = await load({ "/auth/refresh": ["network", "network", "network", "network"], "/me": [{ status: 401, body: { error: { code: "unauthenticated", message: "x" } } }] });
    t.client.setSession(expired());
    await expect(t.client.api.get("/me")).rejects.toMatchObject({ code: "unreachable" });
    expect(t.signedOut).not.toHaveBeenCalled();
    expect(t.client.getSession()?.refreshToken).toBe("r1");
  });

  it("does NOT sign out when the sign-in service is busy (503)", async () => {
    const t = await load({ "/auth/refresh": [{ status: 503 }, { status: 503 }, { status: 503 }, { status: 503 }], "/me": [{ status: 401, body: { error: { code: "unauthenticated", message: "x" } } }] });
    t.client.setSession(expired());
    await expect(t.client.api.get("/me")).rejects.toBeTruthy();
    expect(t.signedOut).not.toHaveBeenCalled();
  });

  it("retries once after a blip and then succeeds", async () => {
    const t = await load({ "/auth/refresh": ["network", { status: 200, body: { token: "new", refreshToken: "r2", expiresAt: new Date(Date.now() + 3600_000).toISOString() } }] });
    t.client.setSession(expired());
    await t.client.api.get("/me");
    expect(t.client.getSession()?.token).toBe("new");
    expect(t.signedOut).not.toHaveBeenCalled();
  });

  it("signs out only when the server refuses the refresh token", async () => {
    const t = await load({ "/auth/refresh": [{ status: 401 }], "/me": [{ status: 401, body: { error: { code: "unauthenticated", message: "x" } } }] });
    t.client.setSession(expired());
    await expect(t.client.api.get("/me")).rejects.toBeTruthy();
    expect(t.signedOut).toHaveBeenCalledTimes(1);
  });

  it("renews once for many requests at the same time", async () => {
    const t = await load({ "/auth/refresh": [{ status: 200, body: { token: "new", refreshToken: "r2", expiresAt: new Date(Date.now() + 3600_000).toISOString() } }] });
    t.client.setSession(expired());
    await Promise.all([t.client.api.get("/a"), t.client.api.get("/b"), t.client.api.get("/c")]);
    expect(t.calls.filter((c) => c === "/auth/refresh")).toHaveLength(1);
  });
});
