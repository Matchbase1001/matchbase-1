/**
 * Sensitive-data vault domain types (TFN / bank / super).
 * Ciphertext lives server-side only; this module never holds key material.
 */

export type VaultSecretKind = "tfn" | "bank_account" | "super_member";

/**
 * Declared reason for a vault read or write. Every privileged call must pass one.
 * Plaintext is never returned for metadata-only purposes.
 */
export type VaultPurpose =
  | "payroll_setup"
  | "aba_export"
  | "stp_reporting"
  | "employee_self_service"
  | "change_verification"
  | "security_audit_metadata"
  | "ui_masked_display"
  | "retention_purge"
  | "key_rotation";

export type VaultItemStatus = "missing" | "present" | "pending_verification" | "scheduled_purge";

/** AES-256-GCM envelope: DEK wraps the payload; KEK wraps the DEK. */
export interface CipherEnvelope {
  alg: "aes-256-gcm";
  /** Logical KEK / key-ring version (e.g. env:v1, kms:alias/…). */
  keyVersion: string;
  /** Base64 DEK ciphertext (wrapped by KEK). */
  wrappedDek: string;
  /** Base64 12-byte IV. */
  iv: string;
  /** Base64 ciphertext || authTag (Node crypto authTagLength=16). */
  ciphertext: string;
  /** Associated data binding (org:employee:kind). */
  aad: string;
}

export interface VaultItemMeta {
  id: string;
  orgId: string;
  employeeId: string;
  kind: VaultSecretKind;
  status: VaultItemStatus;
  /** Display-safe mask only (e.g. •••••6782). */
  masked: string;
  keyVersion: string;
  version: number;
  createdAt: string;
  updatedAt: string;
  /** Set when a dual-control change is awaiting a second actor. */
  pendingChangeId?: string;
}

/** Row shape persisted in sensitive_vault_items (ciphertext never logged). */
export interface VaultItemRecord extends VaultItemMeta {
  envelope: CipherEnvelope;
}

export interface VaultAuditEvent {
  id: string;
  orgId: string;
  employeeId: string;
  kind: VaultSecretKind | "evidence";
  action:
    | "write"
    | "read"
    | "read_denied"
    | "write_denied"
    | "mask_view"
    | "change_requested"
    | "change_approved"
    | "change_rejected"
    | "purge_scheduled"
    | "purge_executed"
    | "rotate_scheduled"
    | "evidence_read"
    | "evidence_write";
  purpose: VaultPurpose;
  actorId: string;
  /** Never contains secret values — status / reason codes only. */
  detail: string;
  at: string;
}

export interface VaultChangeRequest {
  id: string;
  orgId: string;
  employeeId: string;
  kind: VaultSecretKind;
  status: "pending" | "approved" | "rejected" | "expired";
  requestedBy: string;
  /** Encrypted candidate payload (same envelope shape); approved apply writes it. */
  proposedEnvelope: CipherEnvelope;
  proposedMasked: string;
  purpose: VaultPurpose;
  createdAt: string;
  resolvedAt?: string;
  resolvedBy?: string;
  resolutionNote?: string;
}

export interface VaultEvidenceRecord {
  id: string;
  orgId: string;
  employeeId: string;
  /** Logical doc type — tax_declaration, bank_statement, etc. */
  docType: string;
  storageKey: string;
  /** Optional envelope when file bytes are encrypted at rest in app layer. */
  envelope?: CipherEnvelope;
  mimeType: string;
  fileName: string;
  sizeBytes: number;
  createdAt: string;
  createdBy: string;
}

/** Incomplete external dependency markers (honest B / incomplete). */
export type VaultIncompleteCode =
  | "KEK_MISSING"
  | "KMS_NOT_CONFIGURED"
  | "KMS_PROVIDER_STUB"
  | "LIVE_CAPTURE_DISABLED"
  | "DUAL_CONTROL_REQUIRED"
  | "RETENTION_STUB"
  | "ROTATION_STUB"
  | "RECOVERY_STUB";

export class VaultError extends Error {
  readonly code: VaultIncompleteCode | "DENIED" | "NOT_FOUND" | "INVALID" | "CRYPTO";
  constructor(code: VaultError["code"], message: string) {
    super(message);
    this.name = "VaultError";
    this.code = code;
  }
}
