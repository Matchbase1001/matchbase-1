import "server-only";
import Stripe from "stripe";
import { env, integrations } from "@/config/env";

export class StripeConfigError extends Error {}

let client: Stripe | null = null;

export function stripe(): Stripe {
  if (!integrations.stripe) throw new StripeConfigError("Stripe isn't configured.");
  client ??= new Stripe(env.STRIPE_SECRET_KEY!);
  return client;
}
