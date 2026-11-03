import type { VaultSecretKind } from "./types";

/** Digits only. */
export function digitsOnly(value: string): string {
  return value.replace(/\D/g, "");
}

/**
 * Mask an Australian TFN for display. Shows last 3 digits when length ≥ 8.
 * Synthetic test TFNs (e.g. 123456782) are fine; never log the full value.
 */
export function maskTfn(raw: string): string {
  const d = digitsOnly(raw);
  if (d.length < 8) return "TFN •••••";
  return `TFN •••••${d.slice(-3)}`;
}

/** Mask BSB as •••-xxx using last 3 digits of the 6-digit BSB. */
export function maskBsb(bsb: string): string {
  const d = digitsOnly(bsb);
  if (d.length < 6) return "BSB •••-•••";
  return `BSB •••-${d.slice(-3)}`;
}

/** Mask account number — show last 4 digits when available. */
export function maskAccountNumber(account: string): string {
  const d = digitsOnly(account);
  if (d.length < 4) return "Acc ••••";
  return `Acc ••••${d.slice(-4)}`;
}

/** Combined bank display mask: "BSB •••-000 · Acc ••••5678". */
export function maskBankAccount(bsb: string, account: string): string {
  return `${maskBsb(bsb)} · ${maskAccountNumber(account)}`;
}

/** Super member number — last 4 digits. */
export function maskSuperMember(raw: string): string {
  const d = digitsOnly(raw);
  if (d.length < 4) return "Member ••••";
  return `Member ••••${d.slice(-4)}`;
}

export function maskVaultSecret(kind: VaultSecretKind, raw: string, bankBsb?: string): string {
  switch (kind) {
    case "tfn":
      return maskTfn(raw);
    case "bank_account":
      return bankBsb ? maskBankAccount(bankBsb, raw) : maskAccountNumber(raw);
    case "super_member":
      return maskSuperMember(raw);
    default: {
      const _exhaustive: never = kind;
      return _exhaustive;
    }
  }
}

/** True when a string looks like a raw TFN (8–9 digits, optional spaces/dashes). */
export function looksLikeTfn(value: string): boolean {
  const d = digitsOnly(value);
  return d.length === 8 || d.length === 9;
}

/** True when value is a long digit run likely to be an account / member number. */
export function looksLikeAccountOrMember(value: string): boolean {
  const d = digitsOnly(value);
  return d.length >= 6 && d.length <= 12 && /^\d+$/.test(d);
}
