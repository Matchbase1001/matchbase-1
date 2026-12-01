/**
 * Display prices for Matchbase Premium. Checkout charges the Stripe price
 * configured in STRIPE_PRICE_PREMIUM_MONTHLY / STRIPE_PRICE_PREMIUM_ANNUAL.
 * Change these numbers to change what the product shows. A webhook refuses a
 * Stripe price that is not one of those two env vars.
 */
export const PREMIUM_CURRENCY = "AUD" as const;

export const PREMIUM_PRICES = {
  month: { amountCents: 1900, label: "A$19", intervalLabel: "month" },
  year: { amountCents: 14900, label: "A$149", intervalLabel: "year" },
} as const;

export type PremiumInterval = keyof typeof PREMIUM_PRICES;

/** Written explanations and rewrites. The numeric match score does not use this cap. */
export const PREMIUM_AI_MONTHLY_CAP = 80;

export function premiumAnnualSavingCents(): number {
  return PREMIUM_PRICES.month.amountCents * 12 - PREMIUM_PRICES.year.amountCents;
}

export function formatPremiumMoney(cents: number): string {
  return `A$${(cents / 100).toFixed(cents % 100 === 0 ? 0 : 2)}`;
}
