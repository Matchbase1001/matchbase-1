import type { Metadata } from "next";
import Link from "next/link";
import { CheckoutButton } from "@/components/premium/premium-actions";
import { formatPremiumMoney, PREMIUM_PRICES, premiumAnnualSavingCents, type PremiumInterval } from "@/lib/premium/pricing";
import { requireCandidate } from "@/server/auth/session";
import { premiumCheckoutReady } from "@/server/premium/checkout";

export const metadata: Metadata = { title: "Join Premium" };

export default async function PremiumCheckoutPage({ searchParams }: { searchParams: Promise<{ interval?: string }> }) {
  await requireCandidate();
  const interval: PremiumInterval = (await searchParams).interval === "year" ? "year" : "month";
  const price = PREMIUM_PRICES[interval];
  const ready = premiumCheckoutReady(interval);
  const renews = new Date();
  renews.setMonth(renews.getMonth() + (interval === "year" ? 12 : 1));
  return (
    <div className="mx-auto grid max-w-3xl gap-6 lg:grid-cols-[1.1fr_0.9fr]">
      <section className="space-y-4">
        <h1 className="text-2xl font-semibold">Choose billing</h1>
        <div className="grid grid-cols-2 gap-2">
          <Link href="/candidate/premium/checkout?interval=month" className={`rounded-xl border p-4 ${interval === "month" ? "border-primary bg-primary-soft" : "border-border"}`}>
            <p className="font-semibold">Monthly</p>
            <p className="text-sm text-muted-foreground">{PREMIUM_PRICES.month.label} / month</p>
          </Link>
          <Link href="/candidate/premium/checkout?interval=year" className={`rounded-xl border p-4 ${interval === "year" ? "border-primary bg-primary-soft" : "border-border"}`}>
            <p className="font-semibold">Annual</p>
            <p className="text-sm text-muted-foreground">{PREMIUM_PRICES.year.label} / year · save {formatPremiumMoney(premiumAnnualSavingCents())}</p>
          </Link>
        </div>
        <p className="text-sm text-muted-foreground">Premium renews automatically at this price until you cancel. You can cancel in billing and keep access until the period ends. Tax is calculated by Stripe when it is configured for this account.</p>
      </section>
      <section className="h-fit rounded-xl border border-border bg-surface p-5">
        <h2 className="font-semibold">Order summary</h2>
        <dl className="mt-3 space-y-2 text-sm">
          <div className="flex justify-between"><dt>Matchbase Premium</dt><dd>{price.label}</dd></div>
          <div className="flex justify-between"><dt>Billing</dt><dd className="capitalize">{interval}ly</dd></div>
          <div className="flex justify-between"><dt>Tax</dt><dd>Shown by Stripe</dd></div>
          <div className="flex justify-between font-semibold"><dt>Due today</dt><dd>{price.label}</dd></div>
          <div className="flex justify-between text-muted-foreground"><dt>Renews</dt><dd>{renews.toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" })}</dd></div>
        </dl>
        <p className="mt-4 text-xs text-muted-foreground">Visa, Mastercard, American Express, and wallets such as Apple Pay and Google Pay are offered inside Stripe Checkout when the card network and this browser support them. Apple Pay on the web also needs this domain verified with Apple. Card numbers are not stored by Matchbase.</p>
        <div className="mt-4">
          <CheckoutButton interval={interval} ready={ready} />
        </div>
        {!ready ? <p className="mt-2 text-sm text-muted-foreground">Stripe is not configured, so this button cannot take a payment.</p> : null}
      </section>
    </div>
  );
}
