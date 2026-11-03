import { VaultError } from "./types";

/**
 * Live sensitive capture (real TFN / bank / super into the vault) stays OFF until:
 * 1. Vault storage + KMS boundary are ready (this engineering track), and
 * 2. Independent security/privacy review (bucket C) is recorded, and
 * 3. An explicit env flag is set in a controlled environment.
 *
 * Synthetic / unit-test writes use `allowSyntheticTestWrite` on the server API only.
 */
export const LIVE_SENSITIVE_CAPTURE_ENABLED = false;

export function isLiveSensitiveCaptureEnabled(): boolean {
  if (!LIVE_SENSITIVE_CAPTURE_ENABLED) return false;
  // Even if the constant is flipped, require an explicit env affirmation.
  return process.env.VAULT_LIVE_CAPTURE === "enabled";
}

export function assertLiveCaptureAllowed(context: string): void {
  if (isLiveSensitiveCaptureEnabled()) return;
  throw new VaultError(
    "LIVE_CAPTURE_DISABLED",
    `Live sensitive capture is disabled (${context}). Vault engineering and independent security review must complete before UI capture is enabled. See docs/SENSITIVE_DATA_VAULT.md.`,
  );
}

/** UI / form helpers: never show live TFN/bank inputs while capture is gated. */
export function sensitiveCaptureUiState(): {
  liveCaptureEnabled: boolean;
  reason: string;
} {
  return {
    liveCaptureEnabled: isLiveSensitiveCaptureEnabled(),
    reason: isLiveSensitiveCaptureEnabled()
      ? "Live capture enabled for this environment."
      : "Status and masked fields only — live TFN/bank/super capture is not enabled.",
  };
}
