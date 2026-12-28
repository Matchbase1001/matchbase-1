/**
 * All user-facing branding is read from here so the product can be renamed
 * without touching components. Public env vars allow per-deployment overrides.
 */
const name = process.env.NEXT_PUBLIC_BRAND_NAME ?? "Matchbase";
const wordmarkLead = process.env.NEXT_PUBLIC_BRAND_WORDMARK_LEAD ?? "match";
const wordmarkAccent = process.env.NEXT_PUBLIC_BRAND_WORDMARK_ACCENT ?? "base";

/** Public Matchbase address used on copied links, QR codes, and emails. */
export const LIVE_SITE_URL = "https://www.matchbase.com.au";

const LIVE_HOSTS = new Set([
  "matchbase.com.au",
  "www.matchbase.com.au",
  "matchbase1001.vercel.app",
  "matchbase1001-matchbase2.vercel.app",
]);

/**
 * Shareable site address. Production Vercel aliases and the bare domain
 * resolve to www.matchbase.com.au so copied links stay on the live site.
 */
export function resolveSiteUrl(configured = process.env.NEXT_PUBLIC_SITE_URL): string {
  const fallback = "http://localhost:3000";
  const value = (configured?.trim() || fallback).replace(/\/$/, "");
  try {
    const host = new URL(value).hostname.toLowerCase();
    if (LIVE_HOSTS.has(host)) return LIVE_SITE_URL;
    return value;
  } catch {
    return fallback;
  }
}

export const brand = {
  name,
  legalName: process.env.NEXT_PUBLIC_BRAND_LEGAL_NAME ?? name,
  /** Two-tone lowercase wordmark: lead renders in navy, accent in blue. */
  wordmark: { lead: wordmarkLead, accent: wordmarkAccent },
  tagline: "Your Needs. Their Needs. The Right Match",
  description: "Understand both sides. Match with precision. Make smarter hiring decisions through intelligent screening and two-way matching.",
  supportEmail: process.env.NEXT_PUBLIC_SUPPORT_EMAIL ?? "admin@matchbase.com.au",
  siteUrl: resolveSiteUrl(),
} as const;

export type Brand = typeof brand;
