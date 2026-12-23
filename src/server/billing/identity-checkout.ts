import "server-only";
import type Stripe from "stripe";
import { brand } from "@/config/brand";
import { env, integrations } from "@/config/env";
import type { Candidate } from "@/lib/domain/types";
import { IDENTITY_VERIFICATION_PRICE } from "@/lib/profile/verification-centre";
import { persistIdentityVerification } from "@/server/profile/save-candidate";
import { stripe } from "@/server/services/stripe-client";
import { UserFacingError } from "@/server/actions/result";

export function identityCheckoutReady(): boolean {
  return integrations.stripe && Boolean(env.STRIPE_PRICE_IDENTITY);
}

export function identityPaymentRequired(): boolean {
  return identityCheckoutReady();
}

export function identityIsPaid(record?: Candidate["identityVerification"]): boolean {
  return Boolean(record?.paidAt);
}

export async function startIdentityCheckout(args: { userId: string; candidate: Candidate; email: string }): Promise<string> {
  if (!identityCheckoutReady() || !env.STRIPE_PRICE_IDENTITY) {
    throw new UserFacingError("Stripe is not configured for identity verification, so a card cannot be charged.");
  }
  if (identityIsPaid(args.candidate.identityVerification)) {
    throw new UserFacingError("This identity check is already paid.");
  }
  const session = await stripe().checkout.sessions.create({
    mode: "payment",
    customer_email: args.email,
    client_reference_id: args.candidate.id,
    line_items: [{ price: env.STRIPE_PRICE_IDENTITY, quantity: 1 }],
    success_url: `${brand.siteUrl}/candidate/verify/identity?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${brand.siteUrl}/candidate/verify/identity?checkout=cancelled`,
    metadata: {
      kind: "candidate_identity",
      userId: args.userId,
      candidateId: args.candidate.id,
    },
    payment_intent_data: {
      metadata: {
        kind: "candidate_identity",
        userId: args.userId,
        candidateId: args.candidate.id,
      },
    },
  });
  if (!session.url) throw new UserFacingError("Stripe did not return a checkout page.");
  return session.url;
}

export async function applyIdentityCheckout(session: Stripe.Checkout.Session): Promise<boolean> {
  if (session.metadata?.kind !== "candidate_identity") return false;
  if (session.payment_status !== "paid") return false;
  const candidateId = session.metadata.candidateId ?? session.client_reference_id;
  if (!candidateId) return false;
  const { dataMode } = await import("@/server/db/mode");
  const { db } = await import("@/server/demo/store");
  const { loadLiveCandidate } = await import("@/server/queries/live-admin");
  const candidate = dataMode() === "supabase" ? await loadLiveCandidate(candidateId) : db().candidates.find((item) => item.id === candidateId);
  if (!candidate) return false;
  if (session.metadata.userId && candidate.userId && session.metadata.userId !== candidate.userId) return false;
  if (candidate.identityVerification?.paidAt && candidate.identityVerification.stripeCheckoutSessionId === session.id) return true;
  const now = new Date().toISOString();
  candidate.identityVerification = {
    status: candidate.identityVerification?.status ?? "draft",
    country: candidate.identityVerification?.country,
    documentKind: candidate.identityVerification?.documentKind,
    providerId: candidate.identityVerification?.providerId,
    providerRef: candidate.identityVerification?.providerRef,
    consentAt: candidate.identityVerification?.consentAt,
    verifiedAt: candidate.identityVerification?.verifiedAt,
    note: candidate.identityVerification?.note,
    paidAt: candidate.identityVerification?.paidAt ?? now,
    stripeCheckoutSessionId: session.id,
    stripePaymentIntentId: typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id,
    updatedAt: now,
  };
  candidate.profileUpdatedAt = now;
  await persistIdentityVerification(candidate);
  return true;
}

export async function confirmIdentityCheckoutSession(sessionId: string, candidate: Candidate, userId: string): Promise<void> {
  if (!integrations.stripe) return;
  const session = await stripe().checkout.sessions.retrieve(sessionId);
  if (session.metadata?.kind !== "candidate_identity") return;
  if (session.metadata.candidateId !== candidate.id || session.metadata.userId !== userId) return;
  await applyIdentityCheckout(session);
}

export function identityPaymentLabel(): string {
  return IDENTITY_VERIFICATION_PRICE.label;
}
