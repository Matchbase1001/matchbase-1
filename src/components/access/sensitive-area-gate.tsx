import "server-only";
import { passwordlessConfirmationFor } from "@/server/auth/oauth-accounts";
import { getSessionUser, RECENT_SIGN_IN_SECONDS, signedInRecently, type EmployerContext } from "@/server/auth/session";
import { dataMode } from "@/server/db/mode";
import type { PasswordlessProps } from "./passcode-prompt";

/** Passcode-form props for a member with no password (Google/Apple only), or null. */
export async function passwordlessPropsFor(ctx: EmployerContext, returnTo: string): Promise<PasswordlessProps | null> {
  if (dataMode() === "supabase") return null;
  const session = await getSessionUser();
  const confirm = await passwordlessConfirmationFor(ctx.user.id, signedInRecently(session?.authTime, RECENT_SIGN_IN_SECONDS));
  return confirm ? { ...confirm, returnTo } : null;
}
