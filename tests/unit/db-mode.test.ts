import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/config/env", () => ({
  env: {
    APP_DATA_MODE: "demo",
    NEXT_PUBLIC_SUPABASE_URL: undefined,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: undefined,
    SUPABASE_SERVICE_ROLE_KEY: undefined,
  },
  integrations: { supabase: false },
}));

import { env } from "@/config/env";
import {
  __resetWorkforceRepoCacheForTests,
  assertProductionStorageConfigured,
  dataMode,
  getWorkforceRepo,
  missingSupabaseEnvVars,
  StorageError,
} from "@/server/db";
import { ensureDemoWorkforceSeeded } from "@/server/db/demo-workforce-repo";

const mutableEnv = env as {
  APP_DATA_MODE: "demo" | "supabase";
  NEXT_PUBLIC_SUPABASE_URL?: string;
  NEXT_PUBLIC_SUPABASE_ANON_KEY?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
};

beforeEach(() => {
  mutableEnv.APP_DATA_MODE = "demo";
  mutableEnv.NEXT_PUBLIC_SUPABASE_URL = undefined;
  mutableEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY = undefined;
  mutableEnv.SUPABASE_SERVICE_ROLE_KEY = undefined;
  __resetWorkforceRepoCacheForTests();
});

describe("data mode selection", () => {
  it("defaults to demo and returns the demo workforce repo", async () => {
    expect(dataMode()).toBe("demo");
    const repo = getWorkforceRepo();
    ensureDemoWorkforceSeeded();
    const employees = await repo.listEmployees("org_northwind");
    expect(employees.length).toBeGreaterThan(0);
    expect(employees.every((e) => e.orgId === "org_northwind")).toBe(true);
  });

  it("assertProductionStorageConfigured is a no-op in demo mode", () => {
    expect(() => assertProductionStorageConfigured("demo", {})).not.toThrow();
  });

  it("lists exact missing supabase env vars", () => {
    expect(missingSupabaseEnvVars({})).toEqual([
      "NEXT_PUBLIC_SUPABASE_URL",
      "NEXT_PUBLIC_SUPABASE_ANON_KEY",
      "SUPABASE_SERVICE_ROLE_KEY",
    ]);
    expect(
      missingSupabaseEnvVars({
        NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon",
        SUPABASE_SERVICE_ROLE_KEY: "service",
      }),
    ).toEqual([]);
  });

  it("throws StorageError(not_configured) listing missing vars in supabase mode", () => {
    expect(() =>
      assertProductionStorageConfigured("supabase", {
        NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
      }),
    ).toThrow(StorageError);

    try {
      assertProductionStorageConfigured("supabase", {
        NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
      });
    } catch (err) {
      expect(err).toBeInstanceOf(StorageError);
      expect((err as StorageError).code).toBe("not_configured");
      expect((err as StorageError).message).toContain("NEXT_PUBLIC_SUPABASE_ANON_KEY");
      expect((err as StorageError).message).toContain("SUPABASE_SERVICE_ROLE_KEY");
      expect((err as StorageError).message).not.toContain("NEXT_PUBLIC_SUPABASE_URL");
    }
  });
});

describe("no silent demo fallback", () => {
  it("getWorkforceRepo throws not_configured instead of returning demo when supabase creds are missing", () => {
    mutableEnv.APP_DATA_MODE = "supabase";
    expect(() => getWorkforceRepo()).toThrow(StorageError);
    try {
      getWorkforceRepo();
    } catch (err) {
      expect((err as StorageError).code).toBe("not_configured");
      expect((err as StorageError).message).toContain("NEXT_PUBLIC_SUPABASE_URL");
    }
  });

  it("demo store db() is forbidden in supabase mode (no silent fallback)", async () => {
    mutableEnv.APP_DATA_MODE = "supabase";
    const { db } = await import("@/server/demo/store");
    expect(() => db()).toThrow(StorageError);
    try {
      db();
    } catch (err) {
      expect((err as StorageError).code).toBe("forbidden");
    }
  });

  it("demo repo version conflicts surface as StorageError(conflict), not a silent overwrite", async () => {
    mutableEnv.APP_DATA_MODE = "demo";
    const repo = getWorkforceRepo();
    ensureDemoWorkforceSeeded();
    const [employee] = await repo.listEmployees("org_northwind");
    expect(employee).toBeTruthy();
    await expect(
      repo.upsertEmployee({ ...employee!, fullName: "Conflict", version: employee!.version + 1 }, { expectedVersion: employee!.version + 99 }),
    ).rejects.toMatchObject({ code: "conflict" });
  });
});
