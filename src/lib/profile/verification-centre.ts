import type { Candidate, ExperienceEntry } from "@/lib/domain/types";
import { identityIsVerified } from "@/lib/profile/identity-outcome";
import { verificationSummary } from "@/lib/profile/passport";

/**
 * Identity is a separate category from email confirmation.
 * A pass is reported only after a live provider approves the check.
 */
/** Candidate identity check. Shown on Verify so the fee is visible before the journey starts. */
export const IDENTITY_VERIFICATION_PRICE = {
  amount: "2.99",
  currency: "AUD",
  label: "$2.99 AUD",
} as const;

export const IDENTITY_VERIFICATION = {
  status: "not_available" as const,
  label: "Not available",
  summary: "Identity verification lets employers know you are a real user.",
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
 * Incomplete until identity is started.
 * Partial while the identity check is in progress.
 * Complete once a live provider has verified identity.
 */
export function accountVerificationTone(input: Parameters<typeof passportCounts>[0]): AccountVerificationTone {
  if (identityIsVerified(input.identity)) return "complete";
  if (input.identity?.status === "processing" || input.identity?.status === "draft") return "partial";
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
