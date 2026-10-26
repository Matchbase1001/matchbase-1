/**
 * Job scam / risk screening — separate from employer verification.
 * Rule-based first pass; AI may assist later but must not be the sole authority.
 */

export type JobRiskOutcome = "allow" | "clarify" | "hold" | "block";

export type JobRiskFinding = {
  code: string;
  severity: "low" | "medium" | "high";
  message: string;
};

export type JobRiskResult = {
  outcome: JobRiskOutcome;
  findings: JobRiskFinding[];
};

type ScreenableJob = {
  title?: string;
  description?: string;
  locationLabel?: string;
  applicationUrl?: string;
};

const HIGH_PATTERNS: { code: string; re: RegExp; message: string }[] = [
  { code: "fee_request", re: /\b(application fee|pay.*(to apply|registration)|wire (us|money)|send (money|funds|bitcoin|crypto)|crypto(currency)? (wallet|deposit)|investment deposit)\b/i, message: "Job appears to request payment, wire transfers, or cryptocurrency from applicants." },
  { code: "money_mule", re: /\b(receive (and )?(transfer|forward) (money|funds)|act as (a )?money (mule|agent)|process payments (for|on behalf))\b/i, message: "Job appears to ask applicants to receive or move money on behalf of others." },
  { code: "equipment_scam", re: /\b(buy (your|the) (equipment|laptop|kit) (from us|via)|purchase.*(equipment|supplies).*(reimburs|from us))\b/i, message: "Job appears to push equipment-purchase schemes common in employment scams." },
];

const MEDIUM_PATTERNS: { code: string; re: RegExp; message: string }[] = [
  { code: "suspicious_link", re: /\b(bit\.ly|tinyurl|t\.me\/|wa\.me\/|telegram\.|whatsapp)\b/i, message: "Application destination uses a shortened or messaging link that needs review." },
  { code: "unrealistic_pay", re: /\b(\$?\d{2,3},?\d{3}\s*(\+|per week)|earn \$\d{4,} (a|per) (day|week)|guaranteed \$\d+)/i, message: "Pay claims look unrealistic relative to typical Australian hiring ads." },
];

export function screenJobContent(job: ScreenableJob): JobRiskResult {
  const text = [job.title, job.description, job.locationLabel, job.applicationUrl].filter(Boolean).join("\n");
  const findings: JobRiskFinding[] = [];

  for (const p of HIGH_PATTERNS) {
    if (p.re.test(text)) findings.push({ code: p.code, severity: "high", message: p.message });
  }
  for (const p of MEDIUM_PATTERNS) {
    if (p.re.test(text)) findings.push({ code: p.code, severity: "medium", message: p.message });
  }

  if (findings.some((f) => f.severity === "high")) {
    return { outcome: "block", findings };
  }
  if (findings.some((f) => f.severity === "medium")) {
    return { outcome: "hold", findings };
  }
  return { outcome: "allow", findings };
}

export function jobRiskBlockedMessage(result: JobRiskResult): string {
  if (result.outcome === "block") {
    return "This job can't be published because it matches high-risk scam patterns. Edit the listing or contact support.";
  }
  if (result.outcome === "hold") {
    return "This job is held for review before it can go public. You can keep editing the draft.";
  }
  return "Additional clarification is required before publishing.";
}
