import "server-only";
import { envelopeEncrypt, envelopeDecrypt, vaultAad } from "@/lib/vault/crypto";
import type { VaultEvidenceRecord, VaultPurpose } from "@/lib/vault/types";
import { VaultError } from "@/lib/vault/types";
import { assertLiveCaptureAllowed } from "@/lib/vault/capture-gate";
import type { VaultActor } from "./access";
import { assertVaultAccess } from "./access";
import { recordVaultAudit } from "./audit";
import { resolveKek } from "./keys";
import type { VaultStore } from "./store";

function newEvidenceId(): string {
  return `vev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Private evidence/document access pattern for tax/bank supporting files.
 * Bytes may be encrypted with the vault envelope; storageKey points at private
 * object storage (never a public URL). Live capture remains gated.
 */
export async function writeVaultEvidence(opts: {
  store: VaultStore;
  actor: VaultActor;
  orgId: string;
  employeeId: string;
  docType: string;
  fileName: string;
  mimeType: string;
  bytes: Buffer;
  purpose: VaultPurpose;
  /** Synthetic/unit-test bypass for live-capture gate. */
  allowSyntheticTestWrite?: boolean;
}): Promise<VaultEvidenceRecord> {
  if (!opts.allowSyntheticTestWrite) {
    assertLiveCaptureAllowed("writeVaultEvidence");
  }
  assertVaultAccess({
    actor: opts.actor,
    orgId: opts.orgId,
    employeeId: opts.employeeId,
    kind: "evidence",
    purpose: opts.purpose,
    op: "write",
  });

  const { kek, keyVersion } = resolveKek();
  const aad = vaultAad(opts.orgId, opts.employeeId, `evidence:${opts.docType}`);
  const envelope = envelopeEncrypt({ plaintext: opts.bytes, kek, keyVersion, aad });
  const id = newEvidenceId();
  const storageKey = `${opts.orgId}/vault-evidence/${opts.employeeId}/${id}`;

  const rec: VaultEvidenceRecord = {
    id,
    orgId: opts.orgId,
    employeeId: opts.employeeId,
    docType: opts.docType,
    storageKey,
    envelope,
    mimeType: opts.mimeType,
    fileName: opts.fileName.replace(/[^\w.\- ()]/g, "_").slice(0, 120) || "evidence.bin",
    sizeBytes: opts.bytes.length,
    createdAt: new Date().toISOString(),
    createdBy: opts.actor.userId,
  };
  await opts.store.putEvidence(rec);
  await recordVaultAudit(opts.store, {
    orgId: opts.orgId,
    employeeId: opts.employeeId,
    kind: "evidence",
    action: "evidence_write",
    purpose: opts.purpose,
    actorId: opts.actor.userId,
    detail: `Evidence ${rec.id} stored (${rec.docType}, ${rec.sizeBytes} bytes)`,
  });
  return rec;
}

export async function readVaultEvidence(opts: {
  store: VaultStore;
  actor: VaultActor;
  orgId: string;
  evidenceId: string;
  purpose: VaultPurpose;
}): Promise<{ record: VaultEvidenceRecord; bytes: Buffer }> {
  const rec = await opts.store.getEvidence(opts.orgId, opts.evidenceId);
  if (!rec) throw new VaultError("NOT_FOUND", "Vault evidence not found.");

  assertVaultAccess({
    actor: opts.actor,
    orgId: opts.orgId,
    employeeId: rec.employeeId,
    kind: "evidence",
    purpose: opts.purpose,
    op: "read",
  });

  if (!rec.envelope) {
    throw new VaultError("INVALID", "Evidence record has no envelope; refuse plaintext disk fallback.");
  }

  const { kek } = resolveKek();
  const bytes = envelopeDecrypt({ envelope: rec.envelope, kek });
  await recordVaultAudit(opts.store, {
    orgId: opts.orgId,
    employeeId: rec.employeeId,
    kind: "evidence",
    action: "evidence_read",
    purpose: opts.purpose,
    actorId: opts.actor.userId,
    detail: `Evidence ${rec.id} read`,
  });
  return { record: rec, bytes };
}
