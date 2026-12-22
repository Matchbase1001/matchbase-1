import type { Candidate, ExperienceEntry } from "@/lib/domain/types";
import { identityIsVerified } from "@/lib/profile/identity-outcome";
import { verificationSummary } from "@/lib/profile/passport";

/**
 * Identity is a separate category from email confirmation.
 * A pass is reported only after a live provider approves the check.
 */
export const IDENTITY_VERIFICATION = {
  status: "not_available" as const,
  label: "Not available",
  summary: "Confirm that you are the person represented by your Matchbase profile.",
  reason: "No identity provider is connected. Confirming your email, or uploading a photo, does not verify your identity.",
  setup: [
    "Contract a provider that checks a government photo ID.",
    "Add that provider in src/server/verification/providers.ts. The file there only returns pending and must not be treated as a pass.",
    "Store the provider secret on the server. A key in the browser cannot start a check.",
  ],
};

export function identityCentreLabel(record: Candidate["identityVerification"], providerConfigured: boolean) {
  if (identityIsVerified(record)) return { label: "Identity verified", tone: "intelligence" as const };
  if (record?.status === "processing") return { label: "Processing", tone: "neutral" as const };
  if (record?.status === "unsuccessful") return { label: "Unsuccessful", tone: "warning" as const };
  if (record?.status === "draft") return { label: "In progress", tone: "outline" as const };
  if (!providerConfigured) return { label: "Not available", tone: "outline" as const };
  return { label: "Not started", tone: "outline" as const };
}

/** Colour of the candidate Verify navigation item. */
export type AccountVerificationTone = "incomplete" | "partial" | "complete";

/**
 * Incomplete until a verification step is finished.
 * Partial once identity or an employer-confirmed role is done, but not both.
 * Complete matches Fully verified: identity and one employer-confirmed role.
 */
export function accountVerificationTone(input: Parameters<typeof passportCounts>[0]): AccountVerificationTone {
  const counts = passportCounts(input);
  const identityDone = counts.identity === "verified";
  const employmentDone = counts.employment.employerVerified > 0;
  const done = [identityDone, employmentDone].filter(Boolean).length;
  if (done === 2) return "complete";
  if (done > 0) return "partial";
  return "incomplete";
}

export function passportCounts(input: {
  experience: readonly ExperienceEntry[];
  identity?: Candidate["identityVerification"];
}) {
  return {
    identity: identityIsVerified(input.identity) ? ("verified" as const) : IDENTITY_VERIFICATION.status,
    employment: verificationSummary(input.experience),
  };
}
