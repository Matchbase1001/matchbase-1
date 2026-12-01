import "server-only";
import { integrations } from "@/config/env";
import { brand } from "@/config/brand";
import type { PremiumInterval } from "@/lib/premium/pricing";
import { UserFacingError } from "@/server/actions/result";
import { recordAuditEvent } from "@/server/services/notifications";
import { stripe } from "@/server/services/billing";
import { saveSubscription, subscriptionForUser } from "@/server/premium/store";
import { premiumPriceId } from "@/server/premium/stripe-sync";

/**
 * Web Apple Pay is a Stripe Checkout wallet. It appears only after the domain
 * is verified with Apple and the browser supports it. A native iOS app must
 * sell this digital subscription with StoreKit and write the same
 * CandidateSubscription after the App Store receipt is verified. Those two
 * payments are not interchangeable, and neither is simulated here.
 */
export function premiumCheckoutReady(interval: PremiumInterval): boolean {
  return integrations.stripe && Boolean(premiumPriceId(interval));
}

export async function startPremiumCheckout(args: { userId: string; candidateId: string; email: string; interval: PremiumInterval }): Promise<string> {
  const price = premiumPriceId(args.interval);
  if (!integrations.stripe || !price) {
    throw new UserFacingError("Stripe is not configured for Matchbase Premium, so a card cannot be charged.");
  }
  const existing = await subscriptionForUser(args.userId);
  const session = await stripe().checkout.sessions.create({
    mode: "subscription",
    customer: existing?.stripeCustomerId,
    customer_email: existing?.stripeCustomerId ? undefined : args.email,
    client_reference_id: args.userId,
    line_items: [{ price, quantity: 1 }],
    success_url: `${brand.siteUrl}/candidate/premium/billing?checkout=success`,
    cancel_url: `${brand.siteUrl}/candidate/premium/checkout?interval=${args.interval}`,
    metadata: { kind: "candidate_premium", userId: args.userId, candidateId: args.candidateId, interval: args.interval },
    subscription_data: {
      metadata: { kind: "candidate_premium", userId: args.userId, candidateId: args.candidateId, interval: args.interval },
    },
  });
  if (!session.url) throw new UserFacingError("Stripe did not return a checkout page.");
  return session.url;
}

export async function openPremiumPortal(userId: string): Promise<string> {
  const sub = await subscriptionForUser(userId);
  if (!integrations.stripe || !sub?.stripeCustomerId) {
    throw new UserFacingError("There is no Stripe customer for this account yet.");
  }
  const portal = await stripe().billingPortal.sessions.create({
    customer: sub.stripeCustomerId,
    return_url: `${brand.siteUrl}/candidate/premium/billing`,
  });
  return portal.url;
}

export async function schedulePremiumCancellation(userId: string, cancel: boolean): Promise<void> {
  const sub = await subscriptionForUser(userId);
  if (!sub || sub.provider !== "stripe" || !sub.stripeSubscriptionId) {
    throw new UserFacingError("Cancellation of a paid plan happens in Stripe. A demo entitlement is turned off from the demo switch.");
  }
  if (!integrations.stripe) throw new UserFacingError("Stripe is not configured, so the subscription cannot be changed.");
  await stripe().subscriptions.update(sub.stripeSubscriptionId, { cancel_at_period_end: cancel });
  sub.cancelAtPeriodEnd = cancel;
  sub.updatedAt = new Date().toISOString();
  await saveSubscription(sub);
  await recordAuditEvent({
    actorId: userId,
    action: cancel ? "premium.cancel_scheduled" : "premium.cancel_undone",
    targetType: "candidate_subscription",
    targetId: sub.id,
    detail: cancel ? "Cancel at period end requested in Stripe." : "Cancellation undone in Stripe.",
  });
}
