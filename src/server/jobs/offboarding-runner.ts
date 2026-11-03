import "server-only";
import { timingSafeEqual } from "node:crypto";
import { env } from "@/config/env";
import {
  planOffboardingExecuteEffects,
  shouldApplyOffboardingNow,
} from "@/lib/workforce/offboarding";
import { dataMode, getJobsWorkforceRepo } from "@/server/db";
import {
  applyOffboardingTermination,
  isOffboardingExecutionComplete,
} from "@/server/services/offboarding-execute";
import { wf } from "@/server/services/workforce";

const MAX_ATTEMPTS = 8;
const BASE_BACKOFF_MS = 60_000;
/** Running-job lease TTL; expired leases are requeued to pending. */
export const OFFBOARDING_JOB_LEASE_MS = 5 * 60_000;
const RECOVERY_BACKOFF_MS = 60_000;

export type OffboardingRunnerResult = {
  processed: number;
  succeeded: number;
  failed: number;
  skipped: number;
  recovered: number;
};

function configuredJobSecret(): string | undefined {
  return env.OFFBOARDING_JOB_SECRET ?? env.CRON_SECRET;
}

function secretsEqual(provided: string, expected: string): boolean {
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/** Verify a bearer/secret against OFFBOARDING_JOB_SECRET or CRON_SECRET. */
export function verifyOffboardingJobSecret(provided: string | null | undefined): boolean {
  const expected = configuredJobSecret();
  if (!expected || !provided) return false;
  return secretsEqual(provided, expected);
}

function backoffMs(attempts: number): number {
  const exp = Math.min(Math.max(attempts, 1), 6);
  return BASE_BACKOFF_MS * 2 ** (exp - 1);
}

export type ProcessDueOffboardingJobsOpts = {
  /** Required unless NODE_ENV=test and `__allowTestWithoutSecret` is set via test helper. */
  secret?: string | null;
  /** Server clock by default. Client-supplied dates are refused unless secret is valid. */
  asOf?: Date;
  /** Test-only: allow missing secret when NODE_ENV=test. */
  __allowTestWithoutSecret?: boolean;
};

/**
 * Process due scheduled offboarding jobs. Protected by OFFBOARDING_JOB_SECRET / CRON_SECRET.
 *
 * Uses `getJobsWorkforceRepo()` for every job + employee + case + membership +
 * assignment write (service-role in supabase; shared demo store in demo). Never
 * mixes a signed-in userClient into this path — cron has no session cookies.
 *
 * Server time unless a valid secret is presented (tests may pass asOf).
 */
export async function processDueOffboardingJobs(
  opts: ProcessDueOffboardingJobsOpts = {},
): Promise<OffboardingRunnerResult> {
  const expected = configuredJobSecret();
  const allowTest = env.NODE_ENV === "test" && opts.__allowTestWithoutSecret === true;
  if (!allowTest) {
    if (!expected || !verifyOffboardingJobSecret(opts.secret)) {
      throw new Error("Unauthorized: invalid or missing offboarding job secret.");
    }
  }

  // Only a verified secret (or test helper) may override the clock.
  const asOf = opts.asOf && (allowTest || verifyOffboardingJobSecret(opts.secret)) ? opts.asOf : new Date();

  // Consistent jobs client for the entire worker pipeline (claim → effects → status).
  const repo = getJobsWorkforceRepo();

  const recovered = await repo.recoverExpiredScheduledJobLeases(
    "offboarding_execute",
    asOf,
    RECOVERY_BACKOFF_MS,
  );

  const due = await repo.listDueScheduledJobs("offboarding_execute", asOf);

  let succeeded = 0;
  let failed = 0;
  let skipped = 0;
  let processed = 0;

  for (const candidate of due) {
    const claimed = await repo.claimScheduledJob(candidate.id, asOf, OFFBOARDING_JOB_LEASE_MS);
    if (!claimed) {
      skipped++;
      continue;
    }
    processed++;
    const at = new Date().toISOString();

    const heartbeat = async () => {
      await repo.heartbeatScheduledJob(
        claimed.id,
        new Date(Date.now() + OFFBOARDING_JOB_LEASE_MS),
      );
    };

    try {
      const case_ = await repo.getOffboardingCase(claimed.orgId, claimed.payload.caseId);

      if (!case_) {
        await repo.updateScheduledJob({
          ...claimed,
          status: "failed",
          lastError: "Offboarding case missing",
          leaseExpiresAt: undefined,
          updatedAt: at,
        });
        failed++;
        continue;
      }

      if (case_.status === "cancelled") {
        await repo.updateScheduledJob({
          ...claimed,
          status: "cancelled",
          lastError: undefined,
          leaseExpiresAt: undefined,
          updatedAt: at,
        });
        skipped++;
        continue;
      }

      const effects = planOffboardingExecuteEffects(case_.futureShiftsDisposition, case_.effectiveEndDate, asOf, {
        retainOrgMembership: case_.retainOrgMembership === true,
      });

      // Fully complete (including revoke/withdraw checklist) → succeed idempotently.
      if (case_.status === "executed" && isOffboardingExecutionComplete(case_, effects)) {
        await repo.updateScheduledJob({
          ...claimed,
          status: "succeeded",
          lastError: undefined,
          leaseExpiresAt: undefined,
          nextAttemptAt: undefined,
          updatedAt: at,
        });
        succeeded++;
        continue;
      }

      const employee = await repo.getEmployee(claimed.orgId, case_.employeeId);

      if (!employee) {
        await repo.updateScheduledJob({
          ...claimed,
          status: "failed",
          lastError: "Employee missing",
          leaseExpiresAt: undefined,
          updatedAt: at,
        });
        failed++;
        continue;
      }

      // Do NOT treat employee.status === ended alone as success — finish outstanding steps.
      if (!shouldApplyOffboardingNow(case_.effectiveEndDate, asOf)) {
        // Not yet due by workplace calendar date — release back to pending without burning backoff.
        await repo.updateScheduledJob({
          ...claimed,
          status: "pending",
          attempts: Math.max(0, claimed.attempts - 1),
          leaseExpiresAt: undefined,
          nextAttemptAt: undefined,
          lastError: undefined,
          updatedAt: at,
        });
        skipped++;
        continue;
      }

      const orgName =
        dataMode() === "demo"
          ? (wf().organisations.find((o) => o.id === claimed.orgId)?.name ?? "organisation")
          : "organisation";

      await applyOffboardingTermination({
        case_,
        employee,
        orgName,
        actorUserId: case_.startedBy,
        effects,
        at,
        repo,
        onStepComplete: heartbeat,
      });

      if (!isOffboardingExecutionComplete(case_, effects)) {
        throw new Error("Offboarding effects incomplete after apply (checklist unfinished).");
      }

      await repo.updateScheduledJob({
        ...claimed,
        status: "succeeded",
        lastError: undefined,
        nextAttemptAt: undefined,
        leaseExpiresAt: undefined,
        updatedAt: new Date().toISOString(),
      });
      succeeded++;
    } catch (err) {
      const message = err instanceof Error ? err.message : "Offboarding job failed";
      const retry = claimed.attempts < MAX_ATTEMPTS;
      const nextAttemptAt = retry ? new Date(asOf.getTime() + backoffMs(claimed.attempts)).toISOString() : undefined;
      await repo.updateScheduledJob({
        ...claimed,
        status: retry ? "pending" : "failed",
        lastError: message,
        nextAttemptAt,
        leaseExpiresAt: undefined,
        updatedAt: new Date().toISOString(),
      });
      failed++;
    }
  }

  return { processed, succeeded, failed, skipped, recovered };
}

/**
 * Test helper: run the offboarding job processor with an injected secret/asOf.
 * Prefer this over exporting an unprotected server action.
 */
export async function __processDueOffboardingJobsForTests(
  asOf: Date,
  secret?: string,
): Promise<OffboardingRunnerResult> {
  if (env.NODE_ENV !== "test") {
    throw new Error("__processDueOffboardingJobsForTests is only available in tests.");
  }
  const configured = configuredJobSecret();
  if (secret !== undefined) {
    return processDueOffboardingJobs({ asOf, secret });
  }
  if (configured) {
    return processDueOffboardingJobs({ asOf, secret: configured });
  }
  return processDueOffboardingJobs({ asOf, __allowTestWithoutSecret: true });
}
