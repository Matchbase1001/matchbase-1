import "server-only";
import type Stripe from "stripe";
import { env } from "@/config/env";
import type { PremiumInterval } from "@/lib/premium/pricing";
import type { CandidateSubscription, PremiumStatus } from "@/lib/premium/types";
import { recordAuditEvent } from "@/server/services/notifications";
import { newId } from "@/server/util/ids";
import { listSubscriptions, rememberStripeEvent, saveInvoice, saveSubscription, stripeEventSeen, subscriptionForUser } from "@/server/premium/store";

export function premiumPriceId(interval: PremiumInterval): string | null {
  const id = interval === "month" ? env.STRIPE_PRICE_PREMIUM_MONTHLY : env.STRIPE_PRICE_PREMIUM_ANNUAL;
  return id || null;
}

export function intervalFromPrice(priceId: string | undefined): PremiumInterval | null {
  if (priceId && priceId === env.STRIPE_PRICE_PREMIUM_MONTHLY) return "month";
  if (priceId && priceId === env.STRIPE_PRICE_PREMIUM_ANNUAL) return "year";
  return null;
}

function mapStatus(status: Stripe.Subscription.Status): PremiumStatus {
  if (status === "active" || status === "trialing") return "active";
  if (status === "past_due" || status === "unpaid") return "past_due";
  if (status === "incomplete") return "incomplete";
  if (status === "incomplete_expired") return "expired";
  return "canceled";
}

/** Activates or updates Premium only when the Stripe price is one of the configured Premium prices. */
export async function applyPremiumSubscription(s: Stripe.Subscription): Promise<"applied" | "ignored" | "refused"> {
  const meta = s.metadata ?? {};
  const item = s.items.data[0];
  const priced = intervalFromPrice(item?.price.id);
  if (meta.kind !== "candidate_premium" && !priced) return "ignored";
  const userId = meta.userId;
  const candidateId = meta.candidateId;
  if (!userId || !candidateId || !priced) {
    await recordAuditEvent({
      actorId: "system",
      action: "premium.stripe_refused",
      targetType: "candidate_subscription",
      targetId: userId || s.id,
      detail: "Stripe subscription was not activated because the price or account metadata did not match Premium.",
    });
    return "refused";
  }
  const now = new Date().toISOString();
  const existing = await subscriptionForUser(userId);
  const row: CandidateSubscription = {
    id: existing?.id ?? newId("csub"),
    userId,
    candidateId,
    status: mapStatus(s.status),
    interval: priced,
    provider: "stripe",
    currentPeriodStart: item ? new Date(item.current_period_start * 1000).toISOString() : now,
    currentPeriodEnd: item ? new Date(item.current_period_end * 1000).toISOString() : now,
    cancelAtPeriodEnd: s.cancel_at_period_end,
    stripeCustomerId: typeof s.customer === "string" ? s.customer : s.customer.id,
    stripeSubscriptionId: s.id,
    sponsorOrgId: existing?.sponsorOrgId ?? null,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
  await saveSubscription(row);
  await recordAuditEvent({
    actorId: "system",
    action: "premium.subscription_synced",
    targetType: "candidate_subscription",
    targetId: row.id,
    detail: `${s.status} · ${priced}`,
  });
  return "applied";
}

export async function applyPremiumInvoice(inv: Stripe.Invoice, paid: boolean): Promise<boolean> {
  const customerId = typeof inv.customer === "string" ? inv.customer : inv.customer?.id;
  if (!customerId) return false;
  const sub = (await listSubscriptions()).find((row) => row.stripeCustomerId === customerId);
  if (!sub) return false;
  await saveInvoice({
    id: inv.id ?? newId("cinv"),
    userId: sub.userId,
    subscriptionId: sub.id,
    amountCents: paid ? inv.amount_paid : inv.amount_due,
    currency: "AUD",
    status: paid ? "paid" : "open",
    periodLabel: new Date(inv.created * 1000).toLocaleDateString("en-AU", { month: "long", year: "numeric" }),
    stripeInvoiceId: inv.id,
    issuedAt: new Date(inv.created * 1000).toISOString(),
  });
  if (!paid && sub.status === "active") {
    sub.status = "past_due";
    sub.updatedAt = new Date().toISOString();
    await saveSubscription(sub);
  }
  return true;
}

export async function finishStripeEvent(id: string, type: string): Promise<void> {
  if (await stripeEventSeen(id)) return;
  await rememberStripeEvent({ id, type, processedAt: new Date().toISOString() });
}

export { stripeEventSeen };
