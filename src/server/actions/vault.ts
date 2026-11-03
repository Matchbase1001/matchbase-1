"use server";

import { sensitiveCaptureUiState, assertLiveCaptureAllowed, VaultError } from "@/lib/vault";
import { vaultKeyStatus } from "@/server/vault";
import { run, UserFacingError, type ActionResult } from "./result";

/**
 * Server actions for the sensitive-data vault.
 * Live capture stays disabled — these actions refuse plaintext writes from UI
 * until capture-gate + independent review (C) allow it.
 */

export async function getVaultCaptureGate(): Promise<
  ActionResult<{ liveCaptureEnabled: boolean; reason: string; keyStatus: ReturnType<typeof vaultKeyStatus> }>
> {
  return run(async () => {
    const ui = sensitiveCaptureUiState();
    return { ...ui, keyStatus: vaultKeyStatus() };
  });
}

/**
 * Explicit refuse path for any UI that might attempt live TFN/bank write.
 * Do not wire form fields to a real write until docs/SENSITIVE_DATA_VAULT.md
 * marks capture ready and bucket C review is scheduled/complete.
 */
export async function refuseLiveVaultCapture(kind: string): Promise<ActionResult> {
  return run(async () => {
    try {
      assertLiveCaptureAllowed(`ui:${kind}`);
    } catch (err) {
      if (err instanceof VaultError && err.code === "LIVE_CAPTURE_DISABLED") {
        throw new UserFacingError(
          "Live TFN, bank account and super member capture is not enabled. Payroll profiles store status and masked display fields only.",
        );
      }
      throw err;
    }
    throw new UserFacingError("Vault live capture is not available in this build.");
  });
}
