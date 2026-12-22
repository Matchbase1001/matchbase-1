import "server-only";
import { env, integrations } from "@/config/env";

/** Shortest time a person takes to fill in the public apply form. Faster is a script. */
export const MIN_FORM_FILL_MS = 3_000;

/**
 * Optional Cloudflare Turnstile check. Off (always passes) unless both keys are
 * set. If Cloudflare can't be reached the check passes, so an outage on their
 * side never stops real applicants; the other bot checks still apply.
 */
export async function verifyHumanToken(token: string, ip: string): Promise<boolean> {
  if (!integrations.turnstile) return true;
  if (!token) return false;
  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body: new URLSearchParams({ secret: env.TURNSTILE_SECRET_KEY ?? "", response: token, ...(ip && ip !== "local" ? { remoteip: ip } : {}) }),
      signal: AbortSignal.timeout(5_000),
    });
    const body = (await res.json()) as { success?: boolean };
    return body.success === true;
  } catch (err) {
    console.warn("[human-check] Turnstile unreachable, letting the application through", err instanceof Error ? err.message : err);
    return true;
  }
}
