import { afterEach, describe, expect, it } from "vitest";
import { env } from "@/config/env";
import { StorageError } from "@/server/db/errors";
import { __resetWorkforceRepoCacheForTests } from "@/server/db";
import { commit, db, __withDemoStoreAccessForTests } from "@/server/demo/store";

describe("demo store guard under APP_DATA_MODE=supabase", () => {
  const previous = env.APP_DATA_MODE;

  afterEach(() => {
    (env as { APP_DATA_MODE: "demo" | "supabase" }).APP_DATA_MODE = previous;
    __resetWorkforceRepoCacheForTests();
  });

  it("throws StorageError on db()/commit() when mode is supabase", () => {
    (env as { APP_DATA_MODE: "demo" | "supabase" }).APP_DATA_MODE = "supabase";
    expect(() => db()).toThrow(StorageError);
    expect(() => commit()).toThrow(StorageError);
    try {
      db();
    } catch (err) {
      expect(err).toBeInstanceOf(StorageError);
      expect((err as StorageError).code).toBe("forbidden");
      expect((err as StorageError).message).toMatch(/forbidden when APP_DATA_MODE=supabase/i);
    }
  });

  it("does not fall back to demo when production storage is selected", () => {
    (env as { APP_DATA_MODE: "demo" | "supabase" }).APP_DATA_MODE = "supabase";
    expect(() => db()).toThrow(/Use getWorkforceRepo/);
  });

  it("test escape hatch allows isolated reads only in NODE_ENV=test", () => {
    (env as { APP_DATA_MODE: "demo" | "supabase" }).APP_DATA_MODE = "supabase";
    const users = __withDemoStoreAccessForTests(() => db().users.length);
    expect(typeof users).toBe("number");
    expect(() => db()).toThrow(StorageError);
  });
});
