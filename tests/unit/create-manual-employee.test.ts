import { beforeEach, describe, expect, it, vi } from "vitest";
import { createManualEmployee } from "@/server/actions/workforce";
import { encodeSession } from "@/server/auth/session";
import { SESSION_COOKIE } from "@/server/auth/cookie-name";
import { db } from "@/server/demo/store";
import type { DemoState } from "@/server/demo/state";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  headers: async () => ({ get: () => null }),
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined),
    set: (name: string, value: string) => { jar.set(name, value); },
    delete: (name: string) => { jar.delete(name); },
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => { throw new Error(`redirect:${url}`); },
  notFound: () => { throw new Error("notFound"); },
}));

const state = () => db() as DemoState;
function signInAs(userId: string, orgId?: string) {
  jar.set(SESSION_COOKIE, encodeSession({ uid: userId, org: orgId, exp: Math.floor(Date.now() / 1000) + 3600, at: Math.floor(Date.now() / 1000) }));
}

beforeEach(() => {
  jar.clear();
});

describe("createManualEmployee", () => {
  it("creates an onboarding employee for the org", async () => {
    signInAs("usr_maya", "org_northwind");
    const email = `manual.${Date.now()}@example.demo`;
    const res = await createManualEmployee({
      firstName: "Test",
      lastName: "Person",
      email,
    });
    expect(res.ok).toBe(true);
    if (!res.ok || !res.data) throw new Error("fail");
    const emp = state().employees!.find((e) => e.id === res.data!.employeeId);
    expect(emp?.status).toBe("onboarding");
    expect(emp?.email).toBe(email);
  });
});
