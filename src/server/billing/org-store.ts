import "server-only";
import type { Invoice, PlanId, Subscription } from "@/lib/domain/types";
import { StorageError } from "@/server/db/errors";
import { dataMode } from "@/server/db/mode";
import { commit, db } from "@/server/demo/store";
import { serviceClient } from "@/server/supabase/clients";

function fail(action: string, error: { message: string }): never {
  throw new StorageError(`Could not ${action}: ${error.message}`, "unavailable");
}

function mapSubscription(row: Record<string, unknown>): Subscription {
  return {
    id: String(row.id),
    orgId: String(row.org_id),
    planId: (row.plan_id as PlanId) ?? "free",
    status: (row.status as Subscription["status"]) ?? "canceled",
    provider: (row.provider as Subscription["provider"]) ?? "stripe",
    currentPeriodStart: String(row.current_period_start ?? new Date(0).toISOString()),
    currentPeriodEnd: String(row.current_period_end ?? new Date(0).toISOString()),
    cancelAtPeriodEnd: Boolean(row.cancel_at_period_end),
    trialEndsAt: row.trial_ends_at ? String(row.trial_ends_at) : undefined,
    stripeCustomerId: row.stripe_customer_id ? String(row.stripe_customer_id) : undefined,
    stripeSubscriptionId: row.stripe_subscription_id ? String(row.stripe_subscription_id) : undefined,
  };
}

function subscriptionRow(sub: Subscription) {
  return {
    id: sub.id,
    org_id: sub.orgId,
    plan_id: sub.planId,
    status: sub.status,
    provider: sub.provider,
    current_period_start: sub.currentPeriodStart,
    current_period_end: sub.currentPeriodEnd,
    cancel_at_period_end: sub.cancelAtPeriodEnd,
    trial_ends_at: sub.trialEndsAt ?? null,
    stripe_customer_id: sub.stripeCustomerId ?? null,
    stripe_subscription_id: sub.stripeSubscriptionId ?? null,
  };
}

export async function loadOrgSubscription(orgId: string): Promise<Subscription | null> {
  if (dataMode() !== "supabase") return db().subscriptions.find((item) => item.orgId === orgId) ?? null;
  const { data, error } = await serviceClient().from("subscriptions").select("*").eq("org_id", orgId).maybeSingle();
  if (error) fail("load the subscription", error);
  return data ? mapSubscription(data as Record<string, unknown>) : null;
}

export async function saveOrgSubscription(sub: Subscription): Promise<void> {
  if (dataMode() !== "supabase") {
    const rows = db().subscriptions;
    const index = rows.findIndex((item) => item.orgId === sub.orgId);
    if (index >= 0) rows[index] = sub;
    else rows.push(sub);
    const org = db().organisations.find((item) => item.id === sub.orgId);
    if (org) org.planId = sub.planId;
    commit();
    return;
  }
  const { error } = await serviceClient().from("subscriptions").upsert(subscriptionRow(sub), { onConflict: "org_id" });
  if (error) fail("save the subscription", error);
}

export async function orgIdForStripeCustomer(customerId: string): Promise<string | null> {
  if (dataMode() !== "supabase") return db().subscriptions.find((item) => item.stripeCustomerId === customerId)?.orgId ?? null;
  const { data, error } = await serviceClient().from("subscriptions").select("org_id").eq("stripe_customer_id", customerId).maybeSingle();
  if (error) fail("find the Stripe customer", error);
  return data?.org_id ? String(data.org_id) : null;
}

export async function saveOrgInvoice(invoice: Invoice): Promise<void> {
  if (dataMode() !== "supabase") {
    const rows = db().invoices;
    const index = rows.findIndex((item) => item.id === invoice.id);
    if (index >= 0) rows[index] = invoice;
    else rows.unshift(invoice);
    commit();
    return;
  }
  const { error } = await serviceClient().from("invoices").upsert({
    id: invoice.id,
    org_id: invoice.orgId,
    amount: invoice.amount,
    currency: invoice.currency,
    status: invoice.status,
    period_label: invoice.periodLabel,
    provider: invoice.provider,
    issued_at: invoice.issuedAt,
  });
  if (error) fail("save the invoice", error);
}
