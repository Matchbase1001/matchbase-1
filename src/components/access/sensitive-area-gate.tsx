import "server-only";
import { NoAccess, PageHeader } from "@/components/ui/misc";
import { lockedUntil, SENSITIVE_AREAS, type SensitiveArea } from "@/lib/access/passcode-policy";
import { passwordlessConfirmation } from "@/server/auth/oauth-accounts";
import { isUnlocked } from "@/server/auth/passcode";
import { getSessionUser, RECENT_SIGN_IN_SECONDS, signedInRecently, type EmployerContext } from "@/server/auth/session";
import { dataMode } from "@/server/db/mode";
import { db } from "@/server/demo/store";
import { PasscodePrompt, type PasswordlessProps } from "./passcode-prompt";

/** Passcode-form props for a member with no password (Google/Apple only), or null. */
export async function passwordlessPropsFor(ctx: EmployerContext, returnTo: string): Promise<PasswordlessProps | null> {
  if (dataMode() === "supabase") return null;
  const session = await getSessionUser();
  const confirm = passwordlessConfirmation(db(), ctx.user.id, signedInRecently(session?.authTime, RECENT_SIGN_IN_SECONDS));
  return confirm ? { ...confirm, returnTo } : null;
}

/**
 * Returns what to render instead of a sensitive page, or null when the member
 * may see it. The permission is checked first, so a passcode never grants
 * access the member's permission set doesn't include.
 */
export async function sensitiveAreaBlock(ctx: EmployerContext, area: SensitiveArea, noAccessDescription: string): Promise<React.ReactNode | null> {
  const def = SENSITIVE_AREAS[area];
  if (!ctx.can(def.permission)) return <NoAccess description={noAccessDescription} />;
  if (await isUnlocked(ctx)) return null;
  const locked = lockedUntil(ctx.member, new Date());
  const passwordless = ctx.member.passcodeHash ? null : await passwordlessPropsFor(ctx, `/employer/${area}`);
  return (
    <>
      <PageHeader title={def.label} description={`${def.label} is protected. Enter your personal passcode to continue.`} />
      <PasscodePrompt area={def.label} hasPasscode={!!ctx.member.passcodeHash} lockedUntil={locked?.toISOString()} passwordless={passwordless} />
    </>
  );
}
