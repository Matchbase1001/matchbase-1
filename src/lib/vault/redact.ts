import { digitsOnly, looksLikeAccountOrMember, looksLikeTfn } from "./mask";

const REDACTED = "[redacted-sensitive]";

/**
 * Patterns that must never appear in logs, analytics payloads, notifications, or chat.
 * Uses structural shape checks — not a guarantee against all encodings.
 */
const SENSITIVE_FIELD_KEYS = new Set([
  "tfn",
  "taxFileNumber",
  "tax_file_number",
  "bankAccount",
  "bank_account",
  "accountNumber",
  "account_number",
  "bsb",
  "superMemberNumber",
  "super_member_number",
  "memberNumber",
  "member_number",
  "plaintext",
  "secret",
  "ciphertext",
  "wrappedDek",
  "envelope",
]);

/** Replace TFN-/account-shaped digit runs in free text. */
export function redactSecretsFromText(text: string): string {
  if (!text) return text;
  let out = text;
  // 8–9 digit runs (TFN-shaped), allowing common separators.
  out = out.replace(/\b(?:\d[ \-]*){8,9}\b/g, (m) => {
    const d = digitsOnly(m);
    return d.length === 8 || d.length === 9 ? REDACTED : m;
  });
  // BSB + account style: 000-000 12345678
  out = out.replace(/\b\d{3}[-\s]?\d{3}[-\s]?\d{4,10}\b/g, REDACTED);
  return out;
}

/**
 * Deep-redact objects destined for logs / analytics / notifications.
 * Known sensitive keys are replaced; string values are shape-scrubbed.
 */
export function redactSensitiveDeep<T>(value: T): T {
  return walk(value) as T;
}

function walk(value: unknown): unknown {
  if (value == null) return value;
  if (typeof value === "string") return redactSecretsFromText(value);
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (Array.isArray(value)) return value.map(walk);
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_FIELD_KEYS.has(k)) {
        out[k] = REDACTED;
        continue;
      }
      out[k] = walk(v);
    }
    return out;
  }
  return value;
}

/**
 * Throws if a payload (e.g. chat body, notification, analytics event) appears
 * to contain raw TFN / account material. Use before emit paths.
 */
export function assertNoSecretsInPayload(label: string, payload: unknown): void {
  const text =
    typeof payload === "string"
      ? payload
      : JSON.stringify(payload, (_k, v) => (typeof v === "bigint" ? String(v) : v));
  if (!text) return;
  // Quick structural scan on concatenated digit runs.
  const collapsed = text.replace(/[\s\-]/g, "");
  const digitRuns = collapsed.match(/\d{8,12}/g) ?? [];
  for (const run of digitRuns) {
    if (looksLikeTfn(run) || looksLikeAccountOrMember(run)) {
      throw new Error(
        `Refusing to emit ${label}: payload appears to contain sensitive payroll identifiers. Use vault masks only.`,
      );
    }
  }
  if (typeof payload === "object" && payload) {
    for (const key of Object.keys(payload as object)) {
      if (SENSITIVE_FIELD_KEYS.has(key) && key !== "masked" && !key.toLowerCase().includes("mask")) {
        const v = (payload as Record<string, unknown>)[key];
        if (typeof v === "string" && digitsOnly(v).length >= 6) {
          throw new Error(`Refusing to emit ${label}: sensitive field "${key}" must not leave the vault boundary.`);
        }
      }
    }
  }
}

export const SENSITIVE_REDACTION_TOKEN = REDACTED;
