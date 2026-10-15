import "server-only";
import { cookies } from "next/headers";
import { OAUTH_SIGNUP_COOKIE } from "./cookie-name";
import type { PendingOAuthSignup } from "./oauth-accounts";
import { isOAuthProvider, unseal } from "./oidc";

export type { PendingOAuthSignup };

export async function readPendingSignup(): Promise<PendingOAuthSignup | null> {
  const pending = unseal<PendingOAuthSignup>((await cookies()).get(OAUTH_SIGNUP_COOKIE)?.value);
  return pending && isOAuthProvider(pending.provider) && pending.subject ? pending : null;
}

/** Only callable from a Server Function or Route Handler. */
export async function clearPendingSignup() {
  (await cookies()).delete(OAUTH_SIGNUP_COOKIE);
}
