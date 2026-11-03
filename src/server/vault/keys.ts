import "server-only";
import { env } from "@/config/env";
import { VaultError } from "@/lib/vault/types";
import { deriveKekFromSecret } from "@/lib/vault/crypto";

/**
 * Key-management integration boundary.
 *
 * - `none` (default): encrypt/decrypt fail clearly — no invented production keys.
 * - `env`: local/dev/test envelope wrapping via VAULT_KEK_BASE64 (32-byte) or
 *   VAULT_KEK_SECRET (hashed). Never use env wrapping as production KMS.
 * - `aws_kms`: stub — returns incomplete until real AWS credentials/SDK are wired (B).
 */

export type VaultKekProvider = "none" | "env" | "aws_kms";

export type ResolvedKek = {
  provider: VaultKekProvider;
  keyVersion: string;
  /** Raw 32-byte KEK — only present for `env` provider. */
  kek: Buffer;
};

function providerFromEnv(): VaultKekProvider {
  const raw = (env.VAULT_KEK_PROVIDER ?? "none").toLowerCase();
  if (raw === "env" || raw === "aws_kms" || raw === "none") return raw;
  throw new VaultError("KMS_NOT_CONFIGURED", `Unknown VAULT_KEK_PROVIDER="${raw}". Use none | env | aws_kms.`);
}

/**
 * Resolve the active KEK. Fails loudly when provider is none / misconfigured /
 * aws_kms stub — do not invent production key material.
 */
export function resolveKek(): ResolvedKek {
  const provider = providerFromEnv();

  if (provider === "none") {
    throw new VaultError(
      "KEK_MISSING",
      "Vault KEK provider is none. Set VAULT_KEK_PROVIDER=env with VAULT_KEK_BASE64 (dev/test) or VAULT_KEK_PROVIDER=aws_kms with a real key id (production — bucket B).",
    );
  }

  if (provider === "aws_kms") {
    if (!env.VAULT_AWS_KMS_KEY_ID) {
      throw new VaultError(
        "KMS_NOT_CONFIGURED",
        "VAULT_KEK_PROVIDER=aws_kms requires VAULT_AWS_KMS_KEY_ID. Production KMS credentials are not in this repo (bucket B).",
      );
    }
    // INCOMPLETE (B): AWS KMS Encrypt/Decrypt SDK not wired — no fake CMK.
    throw new VaultError(
      "KMS_PROVIDER_STUB",
      `INCOMPLETE: AWS KMS provider stub for key ${env.VAULT_AWS_KMS_KEY_ID}. Wire @aws-sdk/client-kms Encrypt/Decrypt before production use. Independent security review (C) follows implementation.`,
    );
  }

  // provider === "env"
  if (env.VAULT_KEK_BASE64) {
    const kek = Buffer.from(env.VAULT_KEK_BASE64, "base64");
    if (kek.length !== 32) {
      throw new VaultError("KEK_MISSING", "VAULT_KEK_BASE64 must decode to exactly 32 bytes.");
    }
    const version = env.VAULT_KEK_VERSION ?? "env:v1";
    return { provider, keyVersion: version, kek };
  }
  if (env.VAULT_KEK_SECRET) {
    const kek = deriveKekFromSecret(env.VAULT_KEK_SECRET);
    const version = env.VAULT_KEK_VERSION ?? "env:derived:v1";
    return { provider, keyVersion: version, kek };
  }
  throw new VaultError(
    "KEK_MISSING",
    "VAULT_KEK_PROVIDER=env requires VAULT_KEK_BASE64 (32-byte base64) or VAULT_KEK_SECRET. Do not invent production keys.",
  );
}

/** Soft probe for health / docs — does not throw. */
export function vaultKeyStatus(): {
  provider: VaultKekProvider;
  ready: boolean;
  detail: string;
} {
  try {
    const r = resolveKek();
    return { provider: r.provider, ready: true, detail: `KEK ready (${r.keyVersion}).` };
  } catch (err) {
    const provider = (() => {
      try {
        return providerFromEnv();
      } catch {
        return "none" as VaultKekProvider;
      }
    })();
    const detail = err instanceof VaultError ? err.message : "Vault KEK unavailable.";
    return { provider, ready: false, detail };
  }
}
