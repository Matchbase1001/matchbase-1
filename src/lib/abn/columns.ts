import type { OrganisationVerification, VerificationStatus } from "@/lib/domain/types";

const STATUSES: readonly VerificationStatus[] = ["unverified", "pending_review", "abn_validated", "business_verified", "restricted"];

function isStatus(value: unknown): value is VerificationStatus {
  return typeof value === "string" && (STATUSES as readonly string[]).includes(value);
}

/**
 * The live database stores legitimacy in columns, not one `verification` object.
 * The employer screens read `organisation.verification`, so this rebuilds that
 * object from `verification_status`, `verification_source`, `verification_checked_at`
 * and `verification_summary`.
 */
export function organisationVerificationFromColumns(row: {
  verificationStatus?: unknown;
  verificationSource?: unknown;
  verificationCheckedAt?: unknown;
  verificationSummary?: unknown;
}): OrganisationVerification | undefined {
  if (!isStatus(row.verificationStatus)) return undefined;
  const summary =
    row.verificationSummary && typeof row.verificationSummary === "object"
      ? (row.verificationSummary as Record<string, unknown>)
      : {};
  const verification: OrganisationVerification = {
    status: row.verificationStatus,
    source: row.verificationSource === "abr" ? "abr" : "manual",
    checkedAt: typeof row.verificationCheckedAt === "string" && row.verificationCheckedAt ? row.verificationCheckedAt : new Date(0).toISOString(),
  };
  if (typeof summary.reason === "string") verification.reason = summary.reason;
  if (typeof summary.checkedAbn === "string") verification.checkedAbn = summary.checkedAbn;
  if (typeof summary.confirmedName === "string") verification.confirmedName = summary.confirmedName;
  if (summary.matchKind === "likely" || summary.matchKind === "possible" || summary.matchKind === "none") verification.matchKind = summary.matchKind;
  if (typeof summary.reviewedBy === "string") verification.reviewedBy = summary.reviewedBy;
  if (summary.abr && typeof summary.abr === "object") verification.abr = summary.abr as OrganisationVerification["abr"];
  if (summary.identityCheck && typeof summary.identityCheck === "object") {
    verification.identityCheck = summary.identityCheck as OrganisationVerification["identityCheck"];
  }
  if (summary.authorityCheck && typeof summary.authorityCheck === "object") {
    verification.authorityCheck = summary.authorityCheck as OrganisationVerification["authorityCheck"];
  }
  return verification;
}
