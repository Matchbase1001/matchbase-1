import "server-only";

export type { VaultStore } from "./store";
export { createMemoryVaultStore, getMemoryVaultStore, resetMemoryVaultStore } from "./store";

export { resolveKek, vaultKeyStatus } from "./keys";
export type { VaultKekProvider, ResolvedKek } from "./keys";

export type { VaultActor } from "./access";
export {
  assertVaultAccess,
  purposeAllowsPlaintext,
  purposeAllowsWrite,
  permissionsForPurpose,
} from "./access";

export {
  writeVaultSecret,
  readVaultSecret,
  getVaultMaskedStatus,
  applyApprovedVaultChange,
} from "./api";
export type { WriteVaultSecretInput, WriteVaultSecretResult, ReadVaultSecretResult } from "./api";

export { requestVaultChange, resolveVaultChange } from "./change-verify";
export { scheduleVaultPurge, rotateVaultKeys, recoverVaultFromBackup } from "./retention";
export type { RetentionStubResult } from "./retention";
export { writeVaultEvidence, readVaultEvidence } from "./evidence";
export { recordVaultAudit } from "./audit";
export {
  guardLogPayload,
  guardNotificationBody,
  guardChatBody,
  guardAnalyticsPayload,
} from "./guards";
