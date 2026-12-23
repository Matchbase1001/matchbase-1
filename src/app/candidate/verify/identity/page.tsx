import type { Metadata } from "next";
import { IdentityJourney } from "@/components/verification/identity-journey";
import { requireCandidate } from "@/server/auth/session";
import { confirmIdentityCheckoutSession, identityCheckoutReady, identityIsPaid } from "@/server/billing/identity-checkout";
import { getIdentityProvider, identityProcessorName } from "@/server/verification/providers";

export const metadata: Metadata = { title: "Verify your identity" };

export default async function IdentityVerificationPage({
  searchParams,
}: {
  searchParams: Promise<{ checkout?: string; session_id?: string }>;
}) {
  const session = await requireCandidate();
  const params = await searchParams;
  if (params.checkout === "success" && params.session_id) {
    await confirmIdentityCheckoutSession(params.session_id, session.candidate, session.user.id);
  }
  const { candidate } = params.checkout === "success" ? await requireCandidate() : session;
  const provider = getIdentityProvider();
  const capabilities = provider.capabilities();
  return (
    <IdentityJourney
      record={candidate.identityVerification}
      configured={capabilities.configured}
      blocker={capabilities.blocker}
      missing={capabilities.missing}
      processor={identityProcessorName(provider.id)}
      paymentRequired={identityCheckoutReady()}
      paid={identityIsPaid(candidate.identityVerification)}
      checkoutCancelled={params.checkout === "cancelled"}
    />
  );
}
