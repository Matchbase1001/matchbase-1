import { beforeEach, describe, expect, it, vi } from "vitest";
import { setPortalBetaMode } from "@/server/actions/portal-beta";
import { encodeSession } from "@/server/auth/session";
import { SESSION_COOKIE } from "@/server/auth/cookie-name";
import { isBetaMode } from "@/server/beta/mode";
import { DEMO_IDS, ensureDemoPortalUser } from "@/server/demo/seed";
import { db } from "@/server/demo/store";
import type { DemoState } from "@/server/demo/state";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  headers: async () => ({ get: () => null }),
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined),
    set: (name: string, value: string) => {
      jar.set(name, value);
    },
    delete: (name: string) => {
      jar.delete(name);
    },
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
  notFound: () => {
    throw new Error("notFound");
  },
}));

function signInAs(userId: string) {
  jar.set(SESSION_COOKIE, encodeSession({ uid: userId, exp: Math.floor(Date.now() / 1000) + 3600, at: Math.floor(Date.now() / 1000) }));
}

describe("demo admin portal account", () => {
  beforeEach(() => {
    ensureDemoPortalUser(db());
  });

  it("adds the portal account to an older demo file", () => {
    const older = { users: [], credentials: [] } as unknown as DemoState;
    expect(ensureDemoPortalUser(older)).toBe(true);
    expect(older.users[0]).toMatchObject({ id: DEMO_IDS.portalAdmin, platformRole: "portal_admin", isDemo: true });
    expect(ensureDemoPortalUser(older)).toBe(false);
  });

  it("lets that account turn beta mode on and off", async () => {
    const previous = await isBetaMode();
    signInAs(DEMO_IDS.portalAdmin);
    const enable = new FormData();
    enable.set("enabled", "yes");
    const disable = new FormData();
    disable.set("enabled", "no");
    try {
      expect(await setPortalBetaMode(undefined, enable)).toEqual({ ok: true });
      expect(await isBetaMode()).toBe(true);
      expect(await setPortalBetaMode(undefined, disable)).toEqual({ ok: true });
      expect(await isBetaMode()).toBe(false);
    } finally {
      const restore = new FormData();
      restore.set("enabled", previous ? "yes" : "no");
      await setPortalBetaMode(undefined, restore);
    }
  });
});
