import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { unstable_rethrow } from "next/navigation";
import { workUnitAsyncStorage } from "next/dist/server/app-render/work-unit-async-storage.external";
import { env } from "@/config/env";
import { PREVIEW_DEMO_COOKIE } from "@/server/auth/cookie-name";
import { StorageError } from "./errors";

export type DataMode = "demo" | "supabase";

const forcedMode = new AsyncLocalStorage<DataMode>();

/** Runs `fn` as demo or supabase even when the deployment default is the other one. */
export function runWithDataMode<T>(mode: DataMode, fn: () => T): T {
  return forcedMode.run(mode, fn);
}

export const REQUIRED_SUPABASE_ENV_VARS = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
] as const;

export type SupabaseEnvCredentials = Partial<Record<(typeof REQUIRED_SUPABASE_ENV_VARS)[number], string | undefined>>;

/**
 * Preview deployments can keep practice accounts and Google at the same time.
 * The practice-account cookie stays on demo data. A Google session uses Supabase
 * when the preview default is demo. Production ignores these cookies.
 */
function previewCookieMode(): DataMode | null {
  if (process.env.VERCEL_ENV !== "preview") return null;
  if (!env.NEXT_PUBLIC_SUPABASE_URL || !env.NEXT_PUBLIC_SUPABASE_ANON_KEY) return null;
  try {
    const store = workUnitAsyncStorage.getStore();
    if (!store || (store.type !== "request" && store.type !== "prerender-runtime") || !store.cookies) return null;
    const cookies = store.cookies.getAll();
    if (cookies.some((cookie) => cookie.name === PREVIEW_DEMO_COOKIE && cookie.value === "1")) return "demo";
    const google = cookies.some((cookie) => cookie.name.includes("-auth-token") && cookie.value.length > 0);
    if (google && env.APP_DATA_MODE === "demo") return "supabase";
    return null;
  } catch (err) {
    unstable_rethrow(err);
    return null;
  }
}

export function dataMode(): DataMode {
  return forcedMode.getStore() ?? previewCookieMode() ?? env.APP_DATA_MODE;
}

export function missingSupabaseEnvVars(credentials: SupabaseEnvCredentials = currentSupabaseCredentials()): string[] {
  return REQUIRED_SUPABASE_ENV_VARS.filter((key) => !credentials[key]?.trim());
}

function currentSupabaseCredentials(): SupabaseEnvCredentials {
  return {
    NEXT_PUBLIC_SUPABASE_URL: env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    SUPABASE_SERVICE_ROLE_KEY: env.SUPABASE_SERVICE_ROLE_KEY,
  };
}

/**
 * Ensures production (Supabase) storage credentials are present when mode is
 * supabase. Demo mode is a no-op. Throws StorageError(not_configured) listing
 * the exact missing variables — never falls back to demo.
 */
export function assertProductionStorageConfigured(
  mode: DataMode = dataMode(),
  credentials: SupabaseEnvCredentials = currentSupabaseCredentials(),
): void {
  if (mode !== "supabase") return;
  const missing = missingSupabaseEnvVars(credentials);
  if (missing.length === 0) return;
  throw new StorageError(
    `APP_DATA_MODE=supabase requires: ${missing.join(", ")}. Set these environment variables, or use APP_DATA_MODE=demo.`,
    "not_configured",
  );
}
