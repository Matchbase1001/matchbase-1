import "server-only";
import { demoMessagingRepo } from "./demo-messaging-repo";
import { demoWorkforceRepo } from "./demo-workforce-repo";
import { assertProductionStorageConfigured, dataMode, type DataMode } from "./mode";
import { createSupabaseMessagingRepo } from "./supabase-messaging-repo";
import { createSupabaseWorkforceRepo } from "./supabase-workforce-repo";
import type { MessagingRepo } from "./messaging-repo";
import type { WorkforceRepo } from "./workforce-repo";

export { StorageError, isStorageError, type StorageErrorCode } from "./errors";
export {
  assertProductionStorageConfigured,
  dataMode,
  missingSupabaseEnvVars,
  REQUIRED_SUPABASE_ENV_VARS,
  type DataMode,
  type SupabaseEnvCredentials,
} from "./mode";
export type { WorkforceRepo } from "./workforce-repo";
export type { MessagingRepo, AppendMessageResult, HiringConversationMeta } from "./messaging-repo";
export { createDemoWorkforceRepo, demoWorkforceRepo, ensureDemoWorkforceSeeded } from "./demo-workforce-repo";
export { createDemoMessagingRepo, demoMessagingRepo } from "./demo-messaging-repo";
export { createSupabaseWorkforceRepo } from "./supabase-workforce-repo";
export { createSupabaseMessagingRepo } from "./supabase-messaging-repo";

let cached: { mode: DataMode; repo: WorkforceRepo } | null = null;
let cachedJobs: { mode: DataMode; repo: WorkforceRepo } | null = null;
let cachedMessaging: { mode: DataMode; repo: MessagingRepo } | null = null;

/**
 * Returns the workforce repository for the active data mode.
 *
 * - demo → in-memory/JSON demo store (unchanged behaviour).
 * - supabase → Supabase-backed repo. Missing credentials or runtime failures
 *   throw StorageError; this factory never falls back to demo.
 */
export function getWorkforceRepo(): WorkforceRepo {
  const mode = dataMode();
  if (cached?.mode === mode) return cached.repo;

  if (mode === "demo") {
    cached = { mode, repo: demoWorkforceRepo };
    return cached.repo;
  }

  assertProductionStorageConfigured();
  cached = { mode, repo: createSupabaseWorkforceRepo() };
  return cached.repo;
}

/**
 * Jobs / cron workforce repo.
 *
 * Choice: always use a narrowly scoped service-role client for the offboarding
 * worker (and similar protected runners). Cron requests have no signed-in user
 * cookies, so mixing `userClient` for employee/case/membership/assignment writes
 * with `serviceClient` for job claim/update would fail mid-pipeline or leave
 * partial state. Demo mode shares the in-memory repo (no auth boundary).
 */
export function getJobsWorkforceRepo(): WorkforceRepo {
  const mode = dataMode();
  if (cachedJobs?.mode === mode) return cachedJobs.repo;

  if (mode === "demo") {
    cachedJobs = { mode, repo: demoWorkforceRepo };
    return cachedJobs.repo;
  }

  assertProductionStorageConfigured();
  cachedJobs = { mode, repo: createSupabaseWorkforceRepo({ useServiceRole: true }) };
  return cachedJobs.repo;
}

/**
 * Returns the messaging repository for the active data mode.
 * supabase → never falls back to the demo store.
 */
export function getMessagingRepo(): MessagingRepo {
  const mode = dataMode();
  if (cachedMessaging?.mode === mode) return cachedMessaging.repo;

  if (mode === "demo") {
    cachedMessaging = { mode, repo: demoMessagingRepo };
    return cachedMessaging.repo;
  }

  assertProductionStorageConfigured();
  cachedMessaging = { mode, repo: createSupabaseMessagingRepo() };
  return cachedMessaging.repo;
}

/** Test helper: clear the factory cache between mode switches. */
export function __resetWorkforceRepoCacheForTests() {
  cached = null;
  cachedJobs = null;
  cachedMessaging = null;
}
