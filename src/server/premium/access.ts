import "server-only";
import { integrations } from "@/config/env";
import { PREMIUM_AI_MONTHLY_CAP } from "@/lib/premium/pricing";
import { subscriptionGrantsPremium } from "@/lib/premium/types";
import { UserFacingError } from "@/server/actions/result";
import { isBetaMode } from "@/server/beta/mode";
import { listAiUsage, listInvoices, listSubscriptions, subscriptionForUser } from "@/server/premium/store";

/** Premium and interview practice stay in the product, but private beta does not open them. */
export async function requirePremiumOpen(): Promise<void> {
  if (await isBetaMode()) throw new UserFacingError("Matchbase Premium is coming soon.");
}

export async function hasPremium(userId: string, now = new Date()): Promise<boolean> {
  const sub = await subscriptionForUser(userId);
  return subscriptionGrantsPremium(sub, now);
}

export async function requirePremium(userId: string): Promise<void> {
  await requirePremiumOpen();
  if (!(await hasPremium(userId))) {
    throw new UserFacingError("Matchbase Premium is required for this. Explore Premium to see what it includes.");
  }
}

export function requireAi(): void {
  if (!integrations.ai) {
    throw new UserFacingError("Written AI help is not configured. Matchbase will not invent a critique, cover letter, or interview.");
  }
}

export async function assertAiCapacity(candidateId: string, feature: string): Promise<void> {
  requireAi();
  const start = new Date();
  start.setDate(1);
  start.setHours(0, 0, 0, 0);
  const used = (await listAiUsage(candidateId)).filter((row) => row.feature === feature && row.at >= start.toISOString());
  if (used.length >= PREMIUM_AI_MONTHLY_CAP) {
    throw new UserFacingError(`The monthly limit of ${PREMIUM_AI_MONTHLY_CAP} ${feature} requests has been reached.`);
  }
}

export async function premiumAdminStats(now = new Date()) {
  const subs = await listSubscriptions();
  const active = subs.filter((row) => subscriptionGrantsPremium(row, now));
  const canceled = subs.filter((row) => row.status === "canceled" || row.status === "expired");
  const pastDue = subs.filter((row) => row.status === "past_due");
  let failedInvoices = 0;
  for (const sub of subs) {
    const invoices = await listInvoices(sub.userId);
    failedInvoices += invoices.filter((row) => row.status === "open" || row.status === "uncollectible").length;
  }
  return {
    active: active.length,
    canceled: canceled.length,
    pastDue: pastDue.length,
    failedInvoices,
    subscribers: subs.length,
  };
}
