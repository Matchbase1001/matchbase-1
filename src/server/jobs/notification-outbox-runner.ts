import "server-only";
import { timingSafeEqual } from "node:crypto";
import { env } from "@/config/env";
import { processDueNotificationOutbox } from "@/server/services/notifications";
import type { ProcessOutboxResult } from "@/lib/notifications/types";

function configuredJobSecret(): string | undefined {
  return env.OFFBOARDING_JOB_SECRET ?? env.CRON_SECRET;
}

function secretsEqual(provided: string, expected: string): boolean {
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/** Same secret family as offboarding cron — one ops credential for internal runners. */
export function verifyNotificationOutboxSecret(provided: string | null | undefined): boolean {
  const expected = configuredJobSecret();
  if (!expected || !provided) return false;
  return secretsEqual(provided, expected);
}

/**
 * Drain due notification_outbox rows (retry/backoff after partial failure / restart).
 * Does not claim email delivered without a provider acceptance id.
 */
export async function processDueNotificationOutboxJobs(opts?: {
  secret?: string | null;
  limit?: number;
  asOf?: Date;
  __allowTestWithoutSecret?: boolean;
}): Promise<ProcessOutboxResult> {
  const expected = configuredJobSecret();
  const allowTest = env.NODE_ENV === "test" && opts?.__allowTestWithoutSecret === true;
  if (!allowTest) {
    if (!expected || !verifyNotificationOutboxSecret(opts?.secret)) {
      throw new Error("Unauthorized: invalid or missing notification outbox job secret.");
    }
  }
  const asOf =
    opts?.asOf && (allowTest || verifyNotificationOutboxSecret(opts.secret)) ? opts.asOf : new Date();
  return processDueNotificationOutbox({ limit: opts?.limit ?? 50, asOf });
}
