import "server-only";
import { env } from "@/config/env";
import { StorageError } from "./errors";

export type DataMode = "demo" | "supabase";

export const REQUIRED_SUPABASE_ENV_VARS = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
] as const;

export type SupabaseEnvCredentials = Partial<Record<(typeof REQUIRED_SUPABASE_ENV_VARS)[number], string | undefined>>;

export function dataMode(): DataMode {
  return env.APP_DATA_MODE;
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
