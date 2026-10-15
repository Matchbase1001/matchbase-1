import type { Organisation, VerificationStatus } from "@/lib/domain/types";

const PUBLISHABLE: VerificationStatus[] = ["abn_validated", "business_verified"];

export function verificationStatus(org: Pick<Organisation, "verification">): VerificationStatus {
  return org.verification?.status ?? "unverified";
}

/** Drafts are always allowed; public (open) jobs need a validated ABN or a verified business. */
export function canPublishPublicly(org: Pick<Organisation, "verification">): boolean {
  return PUBLISHABLE.includes(verificationStatus(org));
}

export const PUBLISH_BLOCKED_MESSAGE =
  "You can save this job as a draft. Publishing opens once Matchbase has checked your business details.";

/** Labels for staff-facing screens. Only `business_verified` may be called verified. */
export const VERIFICATION_LABELS: Record<VerificationStatus, { label: string; tone: "neutral" | "positive" | "warning" | "danger" | "primary"; description: string }> = {
  unverified: { label: "Not checked", tone: "neutral", description: "We haven't checked your business details yet. You can save drafts, but can't publish jobs." },
  pending_review: { label: "Under review", tone: "warning", description: "We're reviewing your business details by hand. You can save drafts in the meantime." },
  abn_validated: { label: "ABN checked with the ABR", tone: "primary", description: "Your ABN is active and you confirmed the registered name. You can publish jobs." },
  business_verified: { label: "Verified business", tone: "positive", description: "Matchbase has verified this business." },
  restricted: { label: "Restricted", tone: "danger", description: "Publishing is paused until we can confirm your business details." },
};
