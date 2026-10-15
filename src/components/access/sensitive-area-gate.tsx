import "server-only";
import { NoAccess, PageHeader } from "@/components/ui/misc";
import { lockedUntil, SENSITIVE_AREAS, type SensitiveArea } from "@/lib/access/passcode-policy";
import { isUnlocked } from "@/server/auth/passcode";
import type { EmployerContext } from "@/server/auth/session";
import { PasscodePrompt } from "./passcode-prompt";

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
  return (
    <>
      <PageHeader title={def.label} description={`${def.label} is protected. Enter your personal passcode to continue.`} />
      <PasscodePrompt area={def.label} hasPasscode={!!ctx.member.passcodeHash} lockedUntil={locked?.toISOString()} />
    </>
  );
}
