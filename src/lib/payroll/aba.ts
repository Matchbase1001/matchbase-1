/**
 * ABA (Cemtex-style) fixed-width file generation — 120-character records.
 * Test/synthetic use only until a bank's current spec + acceptance testing
 * are evidenced (docs/PAYROLL_COMPLIANCE_REGISTER.md). Never silently
 * truncates or rewrites identity/account fields: over-length input throws.
 */

export interface AbaPayment {
  bsb: string; // 6 digits
  accountNumber: string; // digits, max 9
  accountTitle: string;
  amountCents: number;
  lodgementReference: string;
  remitterName: string;
}

export interface AbaConfig {
  bankAbbreviation: string; // 3 chars, e.g. bank mnemonic supplied by the bank
  userName: string;
  userId: string; // 6 digits, bank-issued
  description: string;
  processingDate: string; // YYYY-MM-DD
  traceBsb: string;
  traceAccount: string;
}

const WIDTH = 120;
function field(value: string, width: number, opts: { align?: "left" | "right"; pad?: string; label: string }): string {
  if (/[^\x20-\x7E]/.test(value)) throw new Error(`${opts.label} contains characters outside the ABA ASCII range.`);
  if (value.length > width) throw new Error(`${opts.label} is longer than ${width} characters and will not be truncated.`);
  return opts.align === "right" ? value.padStart(width, opts.pad ?? " ") : value.padEnd(width, opts.pad ?? " ");
}
const digits = (v: string, label: string) => {
  if (!/^\d+$/.test(v)) throw new Error(`${label} must contain digits only.`);
  return v;
};
export const formatBsb = (bsb: string) => `${digits(bsb, "BSB").padStart(6, "0").slice(0, 3)}-${digits(bsb, "BSB").padStart(6, "0").slice(3)}`;

export function generateAba(payments: AbaPayment[], cfg: AbaConfig): { content: string; totalCents: number; recordCount: number } {
  if (!payments.length) throw new Error("No payments to export.");
  if (!/^\d{6}$/.test(cfg.userId)) throw new Error("Bank user ID must be 6 digits (bank-issued).");
  if (cfg.bankAbbreviation.length !== 3) throw new Error("Bank abbreviation must be 3 characters (bank-issued).");
  const date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(cfg.processingDate);
  if (!date || Number.isNaN(new Date(cfg.processingDate).getTime())) throw new Error("Processing date is invalid.");
  const ddmmyy = `${date[3]}${date[2]}${date[1]!.slice(2)}`;
  const traceBsb = formatBsb(cfg.traceBsb);
  const traceAcct = field(digits(cfg.traceAccount, "Trace account"), 9, { align: "right", label: "Trace account" });

  const header =
    "0" +
    " ".repeat(17) +
    "01" +
    field(cfg.bankAbbreviation, 3, { label: "Bank abbreviation" }) +
    " ".repeat(7) +
    field(cfg.userName, 26, { label: "User name" }) +
    field(cfg.userId, 6, { align: "right", pad: "0", label: "User ID" }) +
    field(cfg.description, 12, { label: "Description" }) +
    ddmmyy +
    " ".repeat(40);

  let total = 0;
  const details = payments.map((p) => {
    digits(p.bsb, "BSB");
    if (p.bsb.length !== 6) throw new Error("BSB must be 6 digits.");
    digits(p.accountNumber, "Account number");
    if (p.accountNumber.length > 9) throw new Error("Account number is longer than 9 digits and will not be truncated.");
    if (!Number.isInteger(p.amountCents) || p.amountCents <= 0) throw new Error("Zero or negative payments are not exported; review the pay run.");
    if (p.amountCents > 9_999_999_999) throw new Error("Payment exceeds the ABA amount field (integer-cent overflow).");
    total += p.amountCents;
    return (
      "1" +
      formatBsb(p.bsb) +
      field(p.accountNumber, 9, { align: "right", label: "Account number" }) +
      " " +
      "50" +
      field(String(p.amountCents), 10, { align: "right", pad: "0", label: "Amount" }) +
      field(p.accountTitle, 32, { label: "Account title" }) +
      field(p.lodgementReference, 18, { label: "Lodgement reference" }) +
      traceBsb +
      traceAcct +
      field(p.remitterName, 16, { label: "Remitter name" }) +
      field("0", 8, { align: "right", pad: "0", label: "Withholding" })
    );
  });

  const trailer =
    "7" +
    "999-999" +
    " ".repeat(12) +
    field(String(total), 10, { align: "right", pad: "0", label: "Net total" }) +
    field(String(total), 10, { align: "right", pad: "0", label: "Credit total" }) +
    field(String(total), 10, { align: "right", pad: "0", label: "Debit total (balancing)" }) +
    " ".repeat(24) +
    field(String(details.length), 6, { align: "right", pad: "0", label: "Detail record count" }) +
    " ".repeat(40);

  const records = [header, ...details, trailer];
  for (const r of records) if (r.length !== WIDTH) throw new Error(`Internal ABA record width error (${r.length} ≠ ${WIDTH}).`);
  return { content: records.join("\r\n") + "\r\n", totalCents: total, recordCount: details.length };
}
