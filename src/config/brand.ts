/**
 * All user-facing branding is read from here so the product can be renamed
 * without touching components. Public env vars allow per-deployment overrides.
 */
const name = process.env.NEXT_PUBLIC_BRAND_NAME ?? "Matchbase";
const wordmarkLead = process.env.NEXT_PUBLIC_BRAND_WORDMARK_LEAD ?? "match";
const wordmarkAccent = process.env.NEXT_PUBLIC_BRAND_WORDMARK_ACCENT ?? "base";

export const brand = {
  name,
  legalName: process.env.NEXT_PUBLIC_BRAND_LEGAL_NAME ?? name,
  /** Two-tone lowercase wordmark: lead renders in navy, accent in blue. */
  wordmark: { lead: wordmarkLead, accent: wordmarkAccent },
  tagline: "Recruit smarter. Match better. Hire faster.",
  description: "Turn applications into actionable hiring decisions with intelligent screening, two-way matching, and workforce planning.",
  supportEmail: process.env.NEXT_PUBLIC_SUPPORT_EMAIL ?? "support@example.com",
  siteUrl: process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000",
} as const;

export type Brand = typeof brand;
