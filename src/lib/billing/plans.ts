import type { FeatureKey, PlanId, SubscriptionPlan } from "@/lib/domain/types";

/**
 * Default plan catalogue. These prices and limits are initial commercial
 * hypotheses, not validated pricing. In Supabase mode they are loaded from the
 * `subscription_plans` table; this file seeds that table and the demo store.
 */
export const DEFAULT_PLANS: SubscriptionPlan[] = [
  {
    id: "free",
    name: "Free",
    priceMonthly: 0,
    currency: "USD",
    limits: { activeJobs: 1, applicationsPerMonth: 50, seats: 2 },
    features: ["csv_import"],
    highlights: ["1 active job", "50 applications / month", "Basic application forms", "Basic candidate dashboard", "Basic filtering"],
  },
  {
    id: "growth",
    name: "Growth",
    priceMonthly: 99,
    currency: "USD",
    limits: { activeJobs: 5, applicationsPerMonth: 500, seats: 5 },
    features: ["csv_import", "matching_explanations", "clarification_autopilot", "saved_shortlists", "basic_analytics"],
    highlights: ["Up to 5 active jobs", "500 applications / month", "Advanced screening", "Matching explanations", "Clarification workflows", "Saved shortlists", "Basic analytics"],
    stripePriceEnv: "STRIPE_PRICE_GROWTH",
  },
  {
    id: "business",
    name: "Business",
    priceMonthly: 299,
    currency: "USD",
    limits: { activeJobs: 20, applicationsPerMonth: 3000, seats: 25 },
    features: [
      "csv_import",
      "matching_explanations",
      "clarification_autopilot",
      "saved_shortlists",
      "basic_analytics",
      "advanced_analytics",
      "what_if_simulator",
      "workforce_puzzle",
      "team_collaboration",
      "marketplace_discovery",
    ],
    highlights: ["Up to 20 active jobs", "3,000 applications / month", "Advanced automation", "What-if Simulator", "Workforce Puzzle", "Team collaboration", "Advanced analytics"],
    stripePriceEnv: "STRIPE_PRICE_BUSINESS",
  },
  {
    id: "enterprise",
    name: "Enterprise",
    priceMonthly: null,
    currency: "USD",
    limits: { activeJobs: null, applicationsPerMonth: null, seats: null },
    features: [
      "csv_import",
      "matching_explanations",
      "clarification_autopilot",
      "saved_shortlists",
      "basic_analytics",
      "advanced_analytics",
      "what_if_simulator",
      "workforce_puzzle",
      "team_collaboration",
      "marketplace_discovery",
      "advanced_permissions",
    ],
    highlights: ["Higher limits", "Multiple departments", "Advanced permissions", "Custom integrations", "Dedicated support", "Enterprise reporting"],
  },
];

export const FEATURE_LABELS: Record<FeatureKey, string> = {
  matching_explanations: "Matching explanations",
  clarification_autopilot: "Missing Information Autopilot",
  saved_shortlists: "Saved shortlists",
  basic_analytics: "Basic analytics",
  advanced_analytics: "Advanced analytics",
  what_if_simulator: "What-if Hiring Simulator",
  workforce_puzzle: "Workforce Puzzle",
  team_collaboration: "Team collaboration",
  marketplace_discovery: "Talent marketplace discovery",
  csv_import: "CSV import",
  advanced_permissions: "Advanced permissions",
};

export function getPlan(plans: SubscriptionPlan[], id: PlanId): SubscriptionPlan {
  const plan = plans.find((p) => p.id === id);
  if (!plan) throw new Error(`Unknown plan: ${id}`);
  return plan;
}

export type EntitlementCheck = { allowed: true } | { allowed: false; reason: string; upgradeTo?: PlanId };

export function hasFeature(plan: SubscriptionPlan, feature: FeatureKey, plans = DEFAULT_PLANS): EntitlementCheck {
  if (plan.features.includes(feature)) return { allowed: true };
  const upgrade = plans.find((p) => p.features.includes(feature) && (p.priceMonthly ?? Infinity) > (plan.priceMonthly ?? 0));
  return {
    allowed: false,
    reason: `${FEATURE_LABELS[feature]} is not included in the ${plan.name} plan.`,
    upgradeTo: upgrade?.id,
  };
}

export function checkLimit(plan: SubscriptionPlan, limit: keyof SubscriptionPlan["limits"], currentUsage: number, increment = 1): EntitlementCheck {
  const max = plan.limits[limit];
  if (max === null) return { allowed: true };
  if (currentUsage + increment <= max) return { allowed: true };
  const label = { activeJobs: "active jobs", applicationsPerMonth: "applications this month", seats: "team seats" }[limit];
  return { allowed: false, reason: `The ${plan.name} plan allows ${max} ${label} (currently ${currentUsage}).` };
}

/** Subscription states that grant plan entitlements. Past-due keeps access during a grace period. */
export function subscriptionGrantsAccess(status: "trialing" | "active" | "past_due" | "canceled"): boolean {
  return status === "trialing" || status === "active" || status === "past_due";
}
