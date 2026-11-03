/**
 * Envelope encryption helpers (AES-256-GCM) using Node crypto.
 * Callers supply a raw KEK (32 bytes); this module never reads env/KMS itself.
 */
import { createCipheriv, createDecipheriv, randomBytes, createHash } from "node:crypto";
import type { CipherEnvelope } from "./types";
import { VaultError } from "./types";

const ALG = "aes-256-gcm" as const;
const IV_LEN = 12;
const AUTH_TAG_LEN = 16;
const DEK_LEN = 32;

function b64(buf: Buffer): string {
  return buf.toString("base64");
}

function fromB64(s: string): Buffer {
  return Buffer.from(s, "base64");
}

/** Derive a stable 32-byte key from arbitrary secret material (dev/test only path). */
export function deriveKekFromSecret(secret: string, label = "matchbase-vault-kek-v1"): Buffer {
  return createHash("sha256").update(`${label}:${secret}`).digest();
}

function assertKek(kek: Buffer): void {
  if (!Buffer.isBuffer(kek) || kek.length !== 32) {
    throw new VaultError("CRYPTO", "KEK must be a 32-byte Buffer.");
  }
}

function wrapDek(kek: Buffer, dek: Buffer, keyVersion: string): { wrappedDek: string; wrapIv: string } {
  const wrapIv = randomBytes(IV_LEN);
  const cipher = createCipheriv(ALG, kek, wrapIv);
  cipher.setAAD(Buffer.from(`dek-wrap:${keyVersion}`));
  const enc = Buffer.concat([cipher.update(dek), cipher.final()]);
  const tag = cipher.getAuthTag();
  return { wrappedDek: b64(Buffer.concat([enc, tag])), wrapIv: b64(wrapIv) };
}

function unwrapDek(kek: Buffer, wrappedDek: string, wrapIv: string, keyVersion: string): Buffer {
  const raw = fromB64(wrappedDek);
  if (raw.length <= AUTH_TAG_LEN) throw new VaultError("CRYPTO", "Invalid wrapped DEK.");
  const data = raw.subarray(0, raw.length - AUTH_TAG_LEN);
  const tag = raw.subarray(raw.length - AUTH_TAG_LEN);
  const decipher = createDecipheriv(ALG, kek, fromB64(wrapIv));
  decipher.setAAD(Buffer.from(`dek-wrap:${keyVersion}`));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]);
}

/**
 * Encrypt plaintext under a fresh DEK; wrap DEK with KEK (envelope pattern).
 * `aad` binds ciphertext to org/employee/kind so envelopes cannot be swapped.
 */
export function envelopeEncrypt(opts: {
  plaintext: string | Buffer;
  kek: Buffer;
  keyVersion: string;
  aad: string;
}): CipherEnvelope {
  assertKek(opts.kek);
  if (!opts.aad) throw new VaultError("INVALID", "AAD is required for vault envelopes.");
  const dek = randomBytes(DEK_LEN);
  const iv = randomBytes(IV_LEN);
  const cipher = createCipheriv(ALG, dek, iv);
  cipher.setAAD(Buffer.from(opts.aad));
  const plain = typeof opts.plaintext === "string" ? Buffer.from(opts.plaintext, "utf8") : opts.plaintext;
  const enc = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();
  const { wrappedDek, wrapIv } = wrapDek(opts.kek, dek, opts.keyVersion);
  // Pack wrap IV into wrappedDek prefix so the stored envelope stays flat:
  // wrappedDek = base64( wrapIv(12) || wrappedDekCipher||tag )
  const packed = b64(Buffer.concat([fromB64(wrapIv), fromB64(wrappedDek)]));
  return {
    alg: ALG,
    keyVersion: opts.keyVersion,
    wrappedDek: packed,
    iv: b64(iv),
    ciphertext: b64(Buffer.concat([enc, tag])),
    aad: opts.aad,
  };
}

export function envelopeDecrypt(opts: { envelope: CipherEnvelope; kek: Buffer }): Buffer {
  assertKek(opts.kek);
  const env = opts.envelope;
  if (env.alg !== ALG) throw new VaultError("CRYPTO", `Unsupported vault algorithm: ${env.alg}`);
  try {
    const packed = fromB64(env.wrappedDek);
    if (packed.length <= IV_LEN) throw new VaultError("CRYPTO", "Invalid wrapped DEK packing.");
    const wrapIv = packed.subarray(0, IV_LEN);
    const wrapped = packed.subarray(IV_LEN);
    const dek = unwrapDek(opts.kek, b64(wrapped), b64(wrapIv), env.keyVersion);

    const raw = fromB64(env.ciphertext);
    if (raw.length <= AUTH_TAG_LEN) throw new VaultError("CRYPTO", "Invalid ciphertext.");
    const data = raw.subarray(0, raw.length - AUTH_TAG_LEN);
    const tag = raw.subarray(raw.length - AUTH_TAG_LEN);
    const decipher = createDecipheriv(ALG, dek, fromB64(env.iv));
    decipher.setAAD(Buffer.from(env.aad));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]);
  } catch (err) {
    if (err instanceof VaultError) throw err;
    throw new VaultError("CRYPTO", "Vault decrypt failed (authentication or key mismatch).");
  }
}

export function envelopeDecryptUtf8(opts: { envelope: CipherEnvelope; kek: Buffer }): string {
  return envelopeDecrypt(opts).toString("utf8");
}

/** Canonical AAD binding for a vault item. */
export function vaultAad(orgId: string, employeeId: string, kind: string): string {
  return `vault:${orgId}:${employeeId}:${kind}`;
}
