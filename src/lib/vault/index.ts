export type {
  VaultSecretKind,
  VaultPurpose,
  VaultItemStatus,
  CipherEnvelope,
  VaultItemMeta,
  VaultItemRecord,
  VaultAuditEvent,
  VaultChangeRequest,
  VaultEvidenceRecord,
  VaultIncompleteCode,
} from "./types";
export { VaultError } from "./types";

export {
  maskTfn,
  maskBsb,
  maskAccountNumber,
  maskBankAccount,
  maskSuperMember,
  maskVaultSecret,
  looksLikeTfn,
  looksLikeAccountOrMember,
  digitsOnly,
} from "./mask";

export {
  redactSecretsFromText,
  redactSensitiveDeep,
  assertNoSecretsInPayload,
  SENSITIVE_REDACTION_TOKEN,
} from "./redact";

export {
  LIVE_SENSITIVE_CAPTURE_ENABLED,
  isLiveSensitiveCaptureEnabled,
  assertLiveCaptureAllowed,
  sensitiveCaptureUiState,
} from "./capture-gate";

export { envelopeEncrypt, envelopeDecrypt, envelopeDecryptUtf8, vaultAad, deriveKekFromSecret } from "./crypto";
