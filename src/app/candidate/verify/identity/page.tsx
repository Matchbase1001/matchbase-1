import type { Metadata } from "next";
import { IdentityJourney } from "@/components/verification/identity-journey";
import { requireCandidate } from "@/server/auth/session";
import { getIdentityProvider } from "@/server/verification/providers";

export const metadata: Metadata = { title: "Verify your identity" };

export default async function IdentityVerificationPage() {
  const { candidate } = await requireCandidate();
  const provider = getIdentityProvider();
  const capabilities = provider.capabilities();
  return (
    <IdentityJourney
      record={candidate.identityVerification}
      configured={capabilities.configured}
      blocker={capabilities.blocker}
      missing={capabilities.missing}
      processor={provider.id === "persona" ? "Persona" : "No identity provider"}
    />
  );
}
