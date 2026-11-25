import "server-only";
import { env, integrations } from "@/config/env";

/**
 * Outbound mail to someone who is not a Matchbase user.
 * The notification outbox has no live mail adapter, so this never reports a message as sent.
 */
export function externalEmailAvailability(): { emailed: false; reason: string } {
  if (!integrations.email || env.EMAIL_PROVIDER === "none") {
    return { emailed: false, reason: "Email is not configured, so nothing was sent. Copy the link if you need to pass it on yourself." };
  }
  return { emailed: false, reason: "Email credentials are present, but outbound mail is not connected yet. Nothing was sent. Copy the link if you need to pass it on yourself." };
}
