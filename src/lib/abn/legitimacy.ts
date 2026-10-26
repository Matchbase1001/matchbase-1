import type { Organisation, VerificationStatus } from "@/lib/domain/types";

/**
 * Public publishing and organisation-as-recruitment outreach require authority
 * verification (`business_verified`). ABN confirmation (`abn_validated`) proves
 * the business exists on the ABR — not that the applicant may represent it.
 */
const PUBLISHABLE: VerificationStatus[] = ["business_verified"];

export function verificationStatus(org: Pick<Organisation, "verification">): VerificationStatus {
  return org.verification?.status ?? "unverified";
}

/** Drafts are always allowed; public (open) jobs need a verified organisation. */
export function canPublishPublicly(org: Pick<Organisation, "verification">): boolean {
  return PUBLISHABLE.includes(verificationStatus(org));
}

/** Same bar as publish: contacting candidates as the organisation. */
export function canActAsVerifiedOrganisation(org: Pick<Organisation, "verification" | "suspendedAt">): boolean {
  if (org.suspendedAt) return false;
  return canPublishPublicly(org);
}

export const PUBLISH_BLOCKED_MESSAGE =
  "Your job is saved and ready to preview. Fully verify your account to publish your job and connect with candidates.";

export const PUBLISH_BLOCKED_HEADING = "Fully verify your account to publish";

export const FULLY_VERIFY_HREF = "/employer/verification";

/** Labels for staff- and employer-facing screens. Only `business_verified` may be called verified. */
export const VERIFICATION_LABELS: Record<
  VerificationStatus,
  { label: string; tone: "neutral" | "positive" | "warning" | "danger" | "primary"; description: string }
> = {
  unverified: {
    label: "Employer account — Verification pending",
    tone: "neutral",
    description: "Explore Matchbase and save job drafts. Publishing and contacting candidates need employer verification.",
  },
  pending_review: {
    label: "Employer account — Under review",
    tone: "warning",
    description: "We're reviewing your authority to represent this business. You can save drafts in the meantime.",
  },
  abn_validated: {
    label: "Employer account — ABN checked",
    tone: "primary",
    description:
      "Your ABN is active on the ABR and the name matches. Fully verify your account with documents or company email before publishing or contacting candidates.",
  },
  business_verified: {
    label: "Verified organisation",
    tone: "positive",
    description: "Matchbase has verified this business and your authority to represent it. You can publish jobs and contact candidates.",
  },
  restricted: {
    label: "Restricted",
    tone: "danger",
    description: "Publishing and organisation outreach are paused until we can confirm your business details.",
  },
};

/** True when another organisation already holds the canonical verified ABN. */
export function abnHeldByVerifiedOrganisation(
  organisations: Pick<Organisation, "id" | "abn" | "verification">[],
  abn: string,
  exceptOrgId?: string,
): boolean {
  return organisations.some(
    (o) => o.id !== exceptOrgId && o.abn === abn && verificationStatus(o) === "business_verified",
  );
}
