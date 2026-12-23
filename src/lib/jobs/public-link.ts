import { brand } from "@/config/brand";

/** Where website sign-in finishes when the phone app started it. */
export const MOBILE_FINISH_PATH = "/auth/mobile/finish";

/** Public application path. The slug is created when the job is published and includes part of the job id. */
export function publicApplicationPath(slug: string): string {
  return `/apply/${slug}`;
}

/** Absolute link an employer can copy. Uses the configured site address. */
export function publicApplicationUrl(slug: string): string {
  return `${brand.siteUrl.replace(/\/$/, "")}${publicApplicationPath(slug)}`;
}

/**
 * A return path that stays on the vacancy the person opened.
 * Anything else is dropped so signup cannot be sent to an employer page.
 */
export function applicationReturnPath(next: unknown): string | null {
  if (typeof next !== "string") return null;
  const path = next.split("#")[0]?.split("?")[0] ?? "";
  if (!path.startsWith("/") || path.startsWith("//") || path.includes("\\") || path.includes("..")) return null;
  if (/^\/candidate\/jobs\/[A-Za-z0-9_-]+$/.test(path)) return path;
  if (/^\/apply\/[a-z0-9-]+$/.test(path)) return path;
  // The phone app's sign-up hands the new session back through this page.
  if (path === MOBILE_FINISH_PATH) return path;
  if (/^\/teams\/join\/[A-Za-z0-9._-]+$/.test(path)) return path;
  return null;
}
