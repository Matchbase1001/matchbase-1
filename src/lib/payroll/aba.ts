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

  const detail = (p: AbaPayment, txnCode: "50" | "13") =>
    "1" +
    formatBsb(p.bsb) +
    field(p.accountNumber, 9, { align: "right", label: "Account number" }) +
    " " +
    txnCode +
    field(String(p.amountCents), 10, { align: "right", pad: "0", label: "Amount" }) +
    field(p.accountTitle, 32, { label: "Account title" }) +
    field(p.lodgementReference, 18, { label: "Lodgement reference" }) +
    traceBsb +
    traceAcct +
    field(p.remitterName, 16, { label: "Remitter name" }) +
    field("0", 8, { align: "right", pad: "0", label: "Withholding" });

  let creditTotal = 0;
  const credits = payments.map((p) => {
    digits(p.bsb, "BSB");
    if (p.bsb.length !== 6) throw new Error("BSB must be 6 digits.");
    digits(p.accountNumber, "Account number");
    if (p.accountNumber.length > 9) throw new Error("Account number is longer than 9 digits and will not be truncated.");
    if (!Number.isInteger(p.amountCents) || p.amountCents <= 0) throw new Error("Zero or negative payments are not exported; review the pay run.");
    if (p.amountCents > 9_999_999_999) throw new Error("Payment exceeds the ABA amount field (integer-cent overflow).");
    creditTotal += p.amountCents;
    return detail(p, "50");
  });

  // Balancing policy (self-balancing file): one debit entry (code 13) against
  // the trace account equals total credits, so the file nets to zero and the
  // trailer's signed totals describe the actual records in the file.
  const balancing = detail(
    { bsb: cfg.traceBsb, accountNumber: cfg.traceAccount, accountTitle: cfg.userName, amountCents: creditTotal, lodgementReference: cfg.description, remitterName: cfg.userName },
    "13",
  );
  const details = [...credits, balancing];
  const debitTotal = creditTotal;
  const netTotal = creditTotal - debitTotal;
  if (creditTotal > 9_999_999_999) throw new Error("File total exceeds the ABA amount field (integer-cent overflow).");

  const trailer =
    "7" +
    "999-999" +
    " ".repeat(12) +
    field(String(netTotal), 10, { align: "right", pad: "0", label: "Net total" }) +
    field(String(creditTotal), 10, { align: "right", pad: "0", label: "Credit total" }) +
    field(String(debitTotal), 10, { align: "right", pad: "0", label: "Debit total" }) +
    " ".repeat(24) +
    field(String(details.length), 6, { align: "right", pad: "0", label: "Detail record count" }) +
    " ".repeat(40);

  const records = [header, ...details, trailer];
  for (const r of records) if (r.length !== WIDTH) throw new Error(`Internal ABA record width error (${r.length} ≠ ${WIDTH}).`);
  return { content: records.join("\r\n") + "\r\n", totalCents: creditTotal, recordCount: details.length };
}

export interface ParsedAba {
  details: { bsb: string; accountNumber: string; txnCode: string; amountCents: number; accountTitle: string }[];
  creditTotalCents: number;
  debitTotalCents: number;
  netTotalCents: number;
  trailer: { netCents: number; creditCents: number; debitCents: number; count: number };
}

/**
 * Independent parser used by tests and reconciliation. Recomputes totals from
 * the detail records by transaction code and cross-checks the trailer — it
 * never trusts the generator's arithmetic.
 */
export function parseAba(content: string): ParsedAba {
  const lines = content.split(/\r\n|\n/).filter((l) => l.length > 0);
  if (lines.length < 2) throw new Error("ABA file must contain at least a header and trailer.");
  for (const l of lines) if (l.length !== WIDTH) throw new Error(`ABA record is ${l.length} chars, expected ${WIDTH}.`);
  if (!lines[0]!.startsWith("0")) throw new Error("First record must be the type-0 header.");
  const trailerLine = lines.at(-1)!;
  if (!trailerLine.startsWith("7")) throw new Error("Last record must be the type-7 trailer.");
  const num = (s: string) => { const n = Number(s); if (!Number.isInteger(n) || n < 0) throw new Error("Non-numeric ABA amount field."); return n; };
  const details = lines.slice(1, -1).map((l) => {
    if (!l.startsWith("1")) throw new Error("Detail records must be type 1.");
    return {
      bsb: l.slice(1, 8),
      accountNumber: l.slice(8, 17).trim(),
      txnCode: l.slice(18, 20),
      amountCents: num(l.slice(20, 30)),
      accountTitle: l.slice(30, 62).trim(),
    };
  });
  const creditTotalCents = details.filter((d) => d.txnCode === "50").reduce((a, d) => a + d.amountCents, 0);
  const debitTotalCents = details.filter((d) => d.txnCode === "13").reduce((a, d) => a + d.amountCents, 0);
  const trailer = {
    netCents: num(trailerLine.slice(20, 30)),
    creditCents: num(trailerLine.slice(30, 40)),
    debitCents: num(trailerLine.slice(40, 50)),
    count: num(trailerLine.slice(74, 80)),
  };
  if (trailer.creditCents !== creditTotalCents) throw new Error("Trailer credit total does not match detail records.");
  if (trailer.debitCents !== debitTotalCents) throw new Error("Trailer debit total does not match detail records.");
  if (trailer.netCents !== creditTotalCents - debitTotalCents) throw new Error("Trailer net total is not credits minus debits.");
  if (trailer.count !== details.length) throw new Error("Trailer record count does not match detail records.");
  return { details, creditTotalCents, debitTotalCents, netTotalCents: creditTotalCents - debitTotalCents, trailer };
}
