import "server-only";
import Stripe from "stripe";
import { env, integrations } from "@/config/env";
import { brand } from "@/config/brand";
import type { PlanId, Subscription } from "@/lib/domain/types";
import { dataMode } from "@/server/db/mode";
import { commit, db } from "@/server/demo/store";
import { newId } from "@/server/util/ids";
import { audit } from "./audit";
import { applyPremiumInvoice, applyPremiumSubscription, finishStripeEvent, stripeEventSeen } from "@/server/premium/stripe-sync";
import { loadOrgSubscription, orgIdForStripeCustomer, saveOrgInvoice, saveOrgSubscription } from "@/server/billing/org-store";
import { applyIdentityCheckout } from "@/server/billing/identity-checkout";
import { stripe as stripeClient } from "@/server/services/stripe-client";

export function stripe() {
  try {
    return stripeClient();
  } catch {
    throw new BillingError("Stripe isn't configured.");
  }
}

/**
 * Billing has two adapters:
 * - Stripe (when STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET are set): Checkout,
 *   Customer Portal and a signature-verified webhook are the only way a plan changes.
 * - Mock (demo data mode only): plan changes apply immediately, are labelled as
 *   simulated and never take payment. Mock billing is refused outside demo mode.
 */
export class BillingError extends Error {}

export function billingMode(): "stripe" | "mock" | "unavailable" {
  if (integrations.stripe) return "stripe";
  return env.APP_DATA_MODE === "demo" ? "mock" : "unavailable";
}

const PRICE_ENV: Partial<Record<PlanId, string | undefined>> = { growth: env.STRIPE_PRICE_GROWTH, business: env.STRIPE_PRICE_BUSINESS };

function planForPrice(priceId: string | undefined): PlanId | null {
  if (!priceId) return null;
  for (const [plan, price] of Object.entries(PRICE_ENV)) if (price && price === priceId) return plan as PlanId;
  return null;
}

async function subscriptionFor(orgId: string): Promise<Subscription> {
  const sub = await loadOrgSubscription(orgId);
  if (!sub) throw new BillingError("No subscription record for this organisation.");
  return sub;
}

/** Starts a plan change. Returns a URL to redirect to (Stripe Checkout) or null when applied in mock mode. */
export async function startPlanChange(args: { orgId: string; userId: string; email: string; planId: PlanId }): Promise<{ url: string | null; simulated: boolean }> {
  const sub = await subscriptionFor(args.orgId);
  if (args.planId === "enterprise") throw new BillingError("Enterprise plans are arranged with our team. Contact sales.");
  const mode = billingMode();

  if (mode === "unavailable") throw new BillingError("Billing isn't configured for this environment.");

  if (mode === "mock") {
    const from = sub.planId;
    const now = new Date();
    sub.planId = args.planId;
    sub.status = "active";
    sub.provider = "mock";
    sub.cancelAtPeriodEnd = false;
    sub.currentPeriodStart = now.toISOString();
    sub.currentPeriodEnd = new Date(now.getTime() + 30 * 86_400_000).toISOString();
    const org = db().organisations.find((o) => o.id === args.orgId);
    if (org) org.planId = args.planId;
    const plan = db().plans.find((p) => p.id === args.planId);
    if (plan?.priceMonthly) {
      db().invoices.unshift({
        id: newId("inv_mock"),
        orgId: args.orgId,
        amount: plan.priceMonthly,
        currency: plan.currency,
        status: "paid",
        periodLabel: now.toLocaleDateString("en", { month: "long", year: "numeric" }),
        issuedAt: now.toISOString(),
        provider: "mock",
      });
    }
    audit({ orgId: args.orgId, actorId: args.userId, action: "billing.plan_changed_simulated", targetType: "subscription", targetId: sub.id, detail: `${from} → ${args.planId}` });
    await saveOrgSubscription(sub);
    return { url: null, simulated: true };
  }

  // Stripe: existing subscribers change plans in the Customer Portal.
  if (sub.provider === "stripe" && sub.stripeSubscriptionId && sub.stripeCustomerId) {
    const portal = await stripe().billingPortal.sessions.create({ customer: sub.stripeCustomerId, return_url: `${brand.siteUrl}/employer/billing` });
    return { url: portal.url, simulated: false };
  }
  if (args.planId === "free") throw new BillingError("You're already on the Free plan.");
  const price = PRICE_ENV[args.planId];
  if (!price) throw new BillingError(`No Stripe price is configured for the ${args.planId} plan (STRIPE_PRICE_${args.planId.toUpperCase()}).`);
  const session = await stripe().checkout.sessions.create({
    mode: "subscription",
    line_items: [{ price, quantity: 1 }],
    customer: sub.stripeCustomerId,
    customer_email: sub.stripeCustomerId ? undefined : args.email,
    client_reference_id: args.orgId,
    metadata: { orgId: args.orgId, planId: args.planId },
    subscription_data: { metadata: { orgId: args.orgId } },
    success_url: `${brand.siteUrl}/employer/billing?checkout=success`,
    cancel_url: `${brand.siteUrl}/employer/billing?checkout=cancelled`,
  });
  if (!session.url) throw new BillingError("Stripe didn't return a checkout URL.");
  return { url: session.url, simulated: false };
}

export async function openPortal(orgId: string): Promise<string> {
  const sub = await subscriptionFor(orgId);
  if (billingMode() !== "stripe" || !sub.stripeCustomerId) throw new BillingError("There's no Stripe billing account for this organisation yet.");
  const portal = await stripe().billingPortal.sessions.create({ customer: sub.stripeCustomerId, return_url: `${brand.siteUrl}/employer/billing` });
  return portal.url;
}

/** Mock-mode only: schedule or undo cancellation at the end of the period. */
export async function setMockCancellation(orgId: string, userId: string, cancel: boolean) {
  if (billingMode() !== "mock") throw new BillingError("Manage cancellation in the billing portal.");
  const sub = await subscriptionFor(orgId);
  if (sub.planId === "free") throw new BillingError("The Free plan has nothing to cancel.");
  sub.cancelAtPeriodEnd = cancel;
  audit({ orgId, actorId: userId, action: cancel ? "billing.cancel_scheduled_simulated" : "billing.cancel_undone_simulated", targetType: "subscription", targetId: sub.id });
  await saveOrgSubscription(sub);
}

// ---------------------------------------------------------------------------
// Webhook (source of truth for Stripe subscriptions)
// ---------------------------------------------------------------------------

const processed: Set<string> = ((globalThis as { __mfStripeEvents?: Set<string> }).__mfStripeEvents ??= new Set());

async function applyStripeSubscription(orgId: string, s: Stripe.Subscription) {
  const sub = await subscriptionFor(orgId);
  const item = s.items.data[0];
  const plan = planForPrice(item?.price.id);
  sub.provider = "stripe";
  sub.stripeSubscriptionId = s.id;
  sub.stripeCustomerId = typeof s.customer === "string" ? s.customer : s.customer.id;
  sub.status = s.status === "active" ? "active" : s.status === "trialing" ? "trialing" : s.status === "past_due" || s.status === "unpaid" ? "past_due" : "canceled";
  sub.cancelAtPeriodEnd = s.cancel_at_period_end;
  if (item) {
    sub.currentPeriodStart = new Date(item.current_period_start * 1000).toISOString();
    sub.currentPeriodEnd = new Date(item.current_period_end * 1000).toISOString();
  }
  sub.planId = sub.status === "canceled" ? "free" : (plan ?? sub.planId);
  await saveOrgSubscription(sub);
  audit({ orgId, actorId: "system", action: "billing.subscription_synced", targetType: "subscription", targetId: sub.id, detail: `${s.status} · ${sub.planId}` });
}

async function orgForCustomer(customerId: string | null | undefined): Promise<string | null> {
  if (!customerId) return null;
  return orgIdForStripeCustomer(customerId);
}

export async function handleStripeWebhook(rawBody: string, signature: string | null): Promise<{ status: number; message: string }> {
  if (!integrations.stripe) return { status: 404, message: "Stripe not configured" };
  if (!signature) return { status: 400, message: "Missing signature" };
  let event: Stripe.Event;
  try {
    event = stripe().webhooks.constructEvent(rawBody, signature, env.STRIPE_WEBHOOK_SECRET!);
  } catch {
    return { status: 400, message: "Invalid signature" };
  }
  if (processed.has(event.id) || (await stripeEventSeen(event.id))) return { status: 200, message: "Already processed" };

  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded": {
      const session = event.data.object;
      if (session.metadata?.kind === "candidate_premium" && typeof session.subscription === "string") {
        const s = await stripe().subscriptions.retrieve(session.subscription);
        await applyPremiumSubscription(s);
        await finishStripeEvent(event.id, event.type);
        break;
      }
      if (session.metadata?.kind === "candidate_identity") {
        await applyIdentityCheckout(session);
        await finishStripeEvent(event.id, event.type);
        break;
      }
      if (event.type === "checkout.session.async_payment_succeeded") break;
      const orgId = session.client_reference_id ?? session.metadata?.orgId;
      if (orgId && session.metadata?.kind !== "candidate_premium" && typeof session.subscription === "string") {
        const s = await stripe().subscriptions.retrieve(session.subscription);
        await applyStripeSubscription(orgId, s);
      }
      break;
    }
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted": {
      const s = event.data.object;
      if (s.metadata?.kind === "candidate_premium") {
        await applyPremiumSubscription(s);
        await finishStripeEvent(event.id, event.type);
        break;
      }
      const orgId = s.metadata?.orgId ?? (await orgForCustomer(typeof s.customer === "string" ? s.customer : s.customer.id));
      if (orgId) await applyStripeSubscription(orgId, s);
      break;
    }
    case "invoice.paid":
    case "invoice.payment_failed": {
      const inv = event.data.object;
      if (await applyPremiumInvoice(inv, event.type === "invoice.paid")) {
        await finishStripeEvent(event.id, event.type);
        break;
      }
      const orgId = await orgForCustomer(typeof inv.customer === "string" ? inv.customer : inv.customer?.id);
      if (orgId) {
        await saveOrgInvoice({
          id: inv.id ?? newId("inv"),
          orgId,
          amount: (event.type === "invoice.paid" ? inv.amount_paid : inv.amount_due) / 100,
          currency: inv.currency.toUpperCase(),
          status: event.type === "invoice.paid" ? "paid" : "open",
          periodLabel: new Date(inv.created * 1000).toLocaleDateString("en", { month: "long", year: "numeric" }),
          issuedAt: new Date(inv.created * 1000).toISOString(),
          provider: "stripe",
        });
        if (event.type === "invoice.payment_failed") {
          const sub = await subscriptionFor(orgId);
          sub.status = "past_due";
          await saveOrgSubscription(sub);
        }
      }
      break;
    }
    default:
      break;
  }
  processed.add(event.id);
  await finishStripeEvent(event.id, event.type);
  if (dataMode() === "demo") commit();
  return { status: 200, message: "ok" };
}
