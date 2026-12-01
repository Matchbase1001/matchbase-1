import type { Metadata } from "next";
import Link from "next/link";
import { CancelPremiumButton, DemoPremiumSwitch, PortalButton } from "@/components/premium/premium-actions";
import { env } from "@/config/env";
import { PREMIUM_PRICES } from "@/lib/premium/pricing";
import { subscriptionGrantsPremium } from "@/lib/premium/types";
import { requireCandidate } from "@/server/auth/session";
import { listInvoices, subscriptionForUser } from "@/server/premium/store";

export const metadata: Metadata = { title: "Premium billing" };

export default async function PremiumBillingPage({ searchParams }: { searchParams: Promise<{ checkout?: string }> }) {
  const { user } = await requireCandidate();
  const sub = await subscriptionForUser(user.id);
  const invoices = await listInvoices(user.id);
  const active = subscriptionGrantsPremium(sub);
  const checkout = (await searchParams).checkout === "success";
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <h1 className="text-2xl font-semibold">Premium billing</h1>
      {checkout ? <p className="rounded-lg bg-surface-subtle px-3 py-2 text-sm">Stripe checkout finished. Premium turns on when Stripe confirms the subscription. Refresh if it has not changed yet.</p> : null}
      <section className="rounded-xl border border-border bg-surface p-5">
        <p className="text-sm text-muted-foreground">Current plan</p>
        <p className="mt-1 text-lg font-semibold">{active ? "Matchbase Premium" : "Free"}</p>
        {sub ? (
          <dl className="mt-3 space-y-1 text-sm">
            <div className="flex justify-between"><dt>Status</dt><dd className="capitalize">{sub.status.replaceAll("_", " ")}</dd></div>
            <div className="flex justify-between"><dt>Price</dt><dd>{PREMIUM_PRICES[sub.interval].label} / {sub.interval}</dd></div>
            <div className="flex justify-between"><dt>{sub.cancelAtPeriodEnd ? "Access until" : "Renews"}</dt><dd>{new Date(sub.currentPeriodEnd).toLocaleDateString("en-AU")}</dd></div>
            <div className="flex justify-between"><dt>Billed by</dt><dd>{sub.provider === "demo" ? "Demo entitlement (not a charge)" : "Stripe"}</dd></div>
          </dl>
        ) : <p className="mt-2 text-sm text-muted-foreground">No subscription yet.</p>}
        {sub?.status === "past_due" ? <p className="mt-3 text-sm text-warning-fg">The last payment did not succeed. Premium stays off until Stripe marks the invoice paid.</p> : null}
        <div className="mt-4 flex flex-wrap gap-2">
          {sub?.provider === "stripe" ? <PortalButton /> : null}
          {sub?.provider === "stripe" && active ? <CancelPremiumButton cancelAtPeriodEnd={sub.cancelAtPeriodEnd} /> : null}
          {!active ? <Link href="/candidate/premium/checkout" className="text-sm font-medium text-primary hover:underline">Join Premium</Link> : null}
        </div>
        {sub?.cancelAtPeriodEnd ? <p className="mt-3 text-sm text-muted-foreground">Cancellation is scheduled. You keep Premium until the date above, then it returns to Free.</p> : null}
      </section>
      <section className="rounded-xl border border-border bg-surface p-5">
        <h2 className="font-semibold">Invoices</h2>
        {invoices.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">No invoices yet. A demo entitlement does not create one.</p> : (
          <ul className="mt-3 space-y-2 text-sm">
            {invoices.map((invoice) => (
              <li key={invoice.id} className="flex justify-between gap-3">
                <span>{invoice.periodLabel}</span>
                <span>A${(invoice.amountCents / 100).toFixed(2)} · {invoice.status}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      {env.APP_DATA_MODE === "demo" ? (
        <section className="rounded-xl border border-dashed border-border p-5">
          <h2 className="font-semibold">Demo entitlement</h2>
          <p className="mt-1 text-sm text-muted-foreground">This switch previews Premium in the demo. It does not charge a card and it is hidden outside demo mode.</p>
          <div className="mt-3"><DemoPremiumSwitch enabled={active && sub?.provider === "demo"} /></div>
        </section>
      ) : null}
    </div>
  );
}
