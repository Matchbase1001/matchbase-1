import "server-only";
import type { VaultPurpose, VaultSecretKind } from "@/lib/vault/types";
import { VaultError } from "@/lib/vault/types";
import type { VaultActor } from "./access";
import { assertVaultAccess } from "./access";
import { recordVaultAudit } from "./audit";
import type { VaultStore } from "./store";

/**
 * Retention / rotation / recovery stubs.
 * External KMS and durable backup tooling are bucket B — these APIs exist so
 * call sites can integrate later without inventing production behaviour.
 */

export type RetentionStubResult = {
  ok: false;
  incomplete: true;
  code: "RETENTION_STUB" | "ROTATION_STUB" | "RECOVERY_STUB";
  message: string;
};

export async function scheduleVaultPurge(opts: {
  store: VaultStore;
  actor: VaultActor;
  orgId: string;
  employeeId: string;
  kind: VaultSecretKind;
  purpose?: VaultPurpose;
}): Promise<RetentionStubResult> {
  const purpose = opts.purpose ?? "retention_purge";
  assertVaultAccess({
    actor: opts.actor,
    orgId: opts.orgId,
    employeeId: opts.employeeId,
    kind: opts.kind,
    purpose,
    op: "write",
  });

  const existing = await opts.store.getItem(opts.orgId, opts.employeeId, opts.kind);
  if (existing) {
    await opts.store.upsertItem({
      ...existing,
      status: "scheduled_purge",
      updatedAt: new Date().toISOString(),
    });
  }

  await recordVaultAudit(opts.store, {
    orgId: opts.orgId,
    employeeId: opts.employeeId,
    kind: opts.kind,
    action: "purge_scheduled",
    purpose,
    actorId: opts.actor.userId,
    detail: "Purge marked locally; durable retention worker + legal hold checks not wired (INCOMPLETE).",
  });

  return {
    ok: false,
    incomplete: true,
    code: "RETENTION_STUB",
    message:
      "INCOMPLETE: Vault purge is marked on the item, but scheduled retention execution, legal-hold checks, and verified deletion evidence require production job wiring + policy sign-off.",
  };
}

export async function rotateVaultKeys(_opts: {
  store: VaultStore;
  actor: VaultActor;
  orgId: string;
}): Promise<RetentionStubResult> {
  // Do not silently no-op — callers must see the incomplete marker.
  throw new VaultError(
    "ROTATION_STUB",
    "INCOMPLETE: Key rotation requires a production KMS (VAULT_KEK_PROVIDER=aws_kms + credentials, bucket B) and a re-wrap job. Not implemented.",
  );
}

export async function recoverVaultFromBackup(_opts: {
  store: VaultStore;
  actor: VaultActor;
  orgId: string;
  backupRef: string;
}): Promise<RetentionStubResult> {
  throw new VaultError(
    "RECOVERY_STUB",
    "INCOMPLETE: Vault recovery requires encrypted backups + KMS access to historical KEKs (bucket B). No recovery path is active in this build.",
  );
}
