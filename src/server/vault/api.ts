import "server-only";
import { envelopeEncrypt, envelopeDecryptUtf8, vaultAad } from "@/lib/vault/crypto";
import { assertLiveCaptureAllowed } from "@/lib/vault/capture-gate";
import { maskVaultSecret } from "@/lib/vault/mask";
import type {
  VaultItemMeta,
  VaultItemRecord,
  VaultPurpose,
  VaultSecretKind,
} from "@/lib/vault/types";
import { VaultError } from "@/lib/vault/types";
import type { VaultActor } from "./access";
import { assertVaultAccess, purposeAllowsPlaintext } from "./access";
import { recordVaultAudit } from "./audit";
import { requestVaultChange, resolveVaultChange } from "./change-verify";
import { resolveKek } from "./keys";
import type { VaultStore } from "./store";
import { getMemoryVaultStore } from "./store";

function newItemId(): string {
  return `vlt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function toMeta(item: VaultItemRecord): VaultItemMeta {
  const { envelope: _e, ...meta } = item;
  return meta;
}

export type WriteVaultSecretInput = {
  store?: VaultStore;
  actor: VaultActor;
  orgId: string;
  employeeId: string;
  kind: VaultSecretKind;
  /** Raw secret — never logged. Synthetic values only in tests. */
  plaintext: string;
  purpose: VaultPurpose;
  /** For bank_account, BSB used only to build the display mask. */
  bankBsb?: string;
  /**
   * Unit/integration tests may write synthetic ciphertext without enabling live capture.
   * Production UI paths must omit this flag.
   */
  allowSyntheticTestWrite?: boolean;
  /** When true, replacing an existing secret skips dual-control (tests / bootstrap only). */
  skipChangeVerification?: boolean;
};

export type WriteVaultSecretResult =
  | { status: "written"; meta: VaultItemMeta }
  | { status: "pending_verification"; changeId: string; meta: VaultItemMeta };

/**
 * Restricted write: permission + purpose + audit. Live capture gated.
 * Replacing an existing secret creates a dual-control change request unless skipped.
 */
export async function writeVaultSecret(input: WriteVaultSecretInput): Promise<WriteVaultSecretResult> {
  const store = input.store ?? getMemoryVaultStore();
  if (!input.allowSyntheticTestWrite) {
    assertLiveCaptureAllowed(`writeVaultSecret:${input.kind}`);
  }
  if (!input.plaintext || !input.plaintext.trim()) {
    throw new VaultError("INVALID", "Vault plaintext must be non-empty.");
  }

  try {
    assertVaultAccess({
      actor: input.actor,
      orgId: input.orgId,
      employeeId: input.employeeId,
      kind: input.kind,
      purpose: input.purpose,
      op: "write",
    });
  } catch (err) {
    await recordVaultAudit(store, {
      orgId: input.orgId,
      employeeId: input.employeeId,
      kind: input.kind,
      action: "write_denied",
      purpose: input.purpose,
      actorId: input.actor.userId,
      detail: err instanceof VaultError ? err.code : "DENIED",
    });
    throw err;
  }

  const { kek, keyVersion } = resolveKek();
  const aad = vaultAad(input.orgId, input.employeeId, input.kind);
  const envelope = envelopeEncrypt({
    plaintext: input.plaintext.trim(),
    kek,
    keyVersion,
    aad,
  });
  const masked = maskVaultSecret(input.kind, input.plaintext, input.bankBsb);
  const existing = await store.getItem(input.orgId, input.employeeId, input.kind);
  const now = new Date().toISOString();

  if (existing && !input.skipChangeVerification) {
    const change = await requestVaultChange({
      store,
      actor: input.actor,
      orgId: input.orgId,
      employeeId: input.employeeId,
      kind: input.kind,
      purpose: input.purpose,
      proposedEnvelope: envelope,
      proposedMasked: masked,
    });
    const pending: VaultItemRecord = {
      ...existing,
      status: "pending_verification",
      pendingChangeId: change.id,
      updatedAt: now,
    };
    await store.upsertItem(pending);
    return { status: "pending_verification", changeId: change.id, meta: toMeta(pending) };
  }

  const item: VaultItemRecord = {
    id: existing?.id ?? newItemId(),
    orgId: input.orgId,
    employeeId: input.employeeId,
    kind: input.kind,
    status: "present",
    masked,
    keyVersion,
    version: (existing?.version ?? 0) + 1,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    envelope,
  };
  await store.upsertItem(item);
  await recordVaultAudit(store, {
    orgId: input.orgId,
    employeeId: input.employeeId,
    kind: input.kind,
    action: "write",
    purpose: input.purpose,
    actorId: input.actor.userId,
    detail: `Vault item written version=${item.version} masked=${masked}`,
  });
  return { status: "written", meta: toMeta(item) };
}

/**
 * Apply an approved dual-control change (second actor already resolved the request).
 */
export async function applyApprovedVaultChange(opts: {
  store?: VaultStore;
  actor: VaultActor;
  changeId: string;
  note?: string;
}): Promise<VaultItemMeta> {
  const store = opts.store ?? getMemoryVaultStore();
  const resolved = await resolveVaultChange({
    store,
    actor: opts.actor,
    changeId: opts.changeId,
    decision: "approved",
    note: opts.note,
  });
  if (resolved.status !== "approved") {
    throw new VaultError("INVALID", "Change was not approved.");
  }

  const existing = await store.getItem(resolved.orgId, resolved.employeeId, resolved.kind);
  const now = new Date().toISOString();
  const item: VaultItemRecord = {
    id: existing?.id ?? newItemId(),
    orgId: resolved.orgId,
    employeeId: resolved.employeeId,
    kind: resolved.kind,
    status: "present",
    masked: resolved.proposedMasked,
    keyVersion: resolved.proposedEnvelope.keyVersion,
    version: (existing?.version ?? 0) + 1,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    envelope: resolved.proposedEnvelope,
    pendingChangeId: undefined,
  };
  await store.upsertItem(item);
  await recordVaultAudit(store, {
    orgId: resolved.orgId,
    employeeId: resolved.employeeId,
    kind: resolved.kind,
    action: "write",
    purpose: "change_verification",
    actorId: opts.actor.userId,
    detail: `Approved change ${resolved.id} applied version=${item.version}`,
  });
  return toMeta(item);
}

export type ReadVaultSecretResult = {
  kind: VaultSecretKind;
  plaintext: string;
  meta: VaultItemMeta;
};

/**
 * Restricted plaintext read: permission + purpose + audit.
 * Never call from UI list paths — use getVaultMaskedStatus instead.
 */
export async function readVaultSecret(opts: {
  store?: VaultStore;
  actor: VaultActor;
  orgId: string;
  employeeId: string;
  kind: VaultSecretKind;
  purpose: VaultPurpose;
}): Promise<ReadVaultSecretResult> {
  const store = opts.store ?? getMemoryVaultStore();

  if (!purposeAllowsPlaintext(opts.purpose)) {
    await recordVaultAudit(store, {
      orgId: opts.orgId,
      employeeId: opts.employeeId,
      kind: opts.kind,
      action: "read_denied",
      purpose: opts.purpose,
      actorId: opts.actor.userId,
      detail: "Purpose does not allow plaintext",
    });
    throw new VaultError("DENIED", `Purpose "${opts.purpose}" cannot read vault plaintext.`);
  }

  try {
    assertVaultAccess({
      actor: opts.actor,
      orgId: opts.orgId,
      employeeId: opts.employeeId,
      kind: opts.kind,
      purpose: opts.purpose,
      op: "read",
    });
  } catch (err) {
    await recordVaultAudit(store, {
      orgId: opts.orgId,
      employeeId: opts.employeeId,
      kind: opts.kind,
      action: "read_denied",
      purpose: opts.purpose,
      actorId: opts.actor.userId,
      detail: err instanceof VaultError ? err.code : "DENIED",
    });
    throw err;
  }

  const item = await store.getItem(opts.orgId, opts.employeeId, opts.kind);
  if (!item || item.status === "missing") {
    throw new VaultError("NOT_FOUND", "Vault item not found.");
  }

  const { kek } = resolveKek();
  const plaintext = envelopeDecryptUtf8({ envelope: item.envelope, kek });
  await recordVaultAudit(store, {
    orgId: opts.orgId,
    employeeId: opts.employeeId,
    kind: opts.kind,
    action: "read",
    purpose: opts.purpose,
    actorId: opts.actor.userId,
    detail: `Plaintext read version=${item.version}`,
  });
  return { kind: opts.kind, plaintext, meta: toMeta(item) };
}

/** Masked / status-only view for UI — never returns plaintext or envelope. */
export async function getVaultMaskedStatus(opts: {
  store?: VaultStore;
  actor: VaultActor;
  orgId: string;
  employeeId: string;
  kind?: VaultSecretKind;
}): Promise<VaultItemMeta[]> {
  const store = opts.store ?? getMemoryVaultStore();
  assertVaultAccess({
    actor: opts.actor,
    orgId: opts.orgId,
    employeeId: opts.employeeId,
    kind: opts.kind ?? "tfn",
    purpose: "ui_masked_display",
    op: "mask",
  });

  const items = await store.listItemsForEmployee(opts.orgId, opts.employeeId);
  const filtered = opts.kind ? items.filter((i) => i.kind === opts.kind) : items;
  await recordVaultAudit(store, {
    orgId: opts.orgId,
    employeeId: opts.employeeId,
    kind: opts.kind ?? "tfn",
    action: "mask_view",
    purpose: "ui_masked_display",
    actorId: opts.actor.userId,
    detail: `Masked status for ${filtered.length} item(s)`,
  });
  return filtered.map(toMeta);
}
