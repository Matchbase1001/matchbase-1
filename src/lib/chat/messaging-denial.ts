/**
 * Stable denial messages for hiring + team messaging actions.
 * MessageThread surfaces these via toast on failed send/retry — keep them short.
 */

export const MESSAGING_DENIAL = {
  /** Cookie/session missing or expired — client should reconnect / sign in again. */
  sessionExpired: "Sign in again to continue messaging.",
  /** Conversation exists but the caller lost membership / employment / hiring access. */
  revokedAccess: "You no longer have access to this conversation.",
  /** Unknown id or no permission to confirm existence (no tenant leak). */
  notFound: "Conversation not found.",
  /** Workplace chat without active employment or org membership. */
  noWorkplaceAccess: "You do not have workplace access to this organisation.",
} as const;

export type MessagingDenialKind = keyof typeof MESSAGING_DENIAL;

/** Classify a messaging action error for tests and reconnect UX. */
export function classifyMessagingDenial(message: string | undefined | null): MessagingDenialKind | null {
  if (!message) return null;
  const trimmed = message.trim();
  for (const [kind, text] of Object.entries(MESSAGING_DENIAL) as [MessagingDenialKind, string][]) {
    if (trimmed === text) return kind;
  }
  // Legacy / soft matches so older strings still map in tests.
  if (/sign in/i.test(trimmed)) return "sessionExpired";
  if (/no longer have access|can't send messages|can't open this chat/i.test(trimmed)) return "revokedAccess";
  if (/conversation not found|chat could not be found/i.test(trimmed)) return "notFound";
  if (/workplace access/i.test(trimmed)) return "noWorkplaceAccess";
  return null;
}

/** True when the user should be prompted to sign in / reconnect rather than retry forever. */
export function isMessagingSessionDenial(message: string | undefined | null): boolean {
  return classifyMessagingDenial(message) === "sessionExpired";
}

/** True when access was revoked — retry will not help until access is restored. */
export function isMessagingRevokedDenial(message: string | undefined | null): boolean {
  const kind = classifyMessagingDenial(message);
  return kind === "revokedAccess" || kind === "noWorkplaceAccess";
}
