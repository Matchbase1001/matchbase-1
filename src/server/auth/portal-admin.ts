import "server-only";

import { env } from "@/config/env";
import type { User } from "@/lib/domain/types";
import { hashPassword, verifyPassword } from "@/server/auth/password";
import type { DemoState } from "@/server/demo/state";
import { dataMode } from "@/server/db/mode";
import { isSolePortalEmail } from "@/server/auth/supabase-oauth";
import { serviceClient } from "@/server/supabase/clients";

/** Stable id so the portal account is not looked up by email when its role is applied. */
export const PORTAL_ADMIN_USER_ID = "usr_portal_admin";

export const PORTAL_HOME = "/admin-portal";
export const PORTAL_PASSWORD = "/admin-portal/password";

/**
 * The current auth system has no MFA factor (no TOTP, WebAuthn, or supplier).
 * Access stays role-gated. If this is flipped on before a real check exists,
 * the portal refuses everyone instead of skipping the factor.
 */
export const PORTAL_MFA = { supported: false as const };

export function portalHome(user: Pick<User, "platformRole" | "mustChangePassword">): string | null {
  if (user.platformRole !== "portal_admin") return null;
  if (PORTAL_MFA.supported) return null;
  return user.mustChangePassword ? PORTAL_PASSWORD : PORTAL_HOME;
}

/** True only for the reserved bootstrap address. Does not grant a role. */
export function isReservedPortalEmail(email: string): boolean {
  const reserved = env.PORTAL_ADMIN_EMAIL?.toLowerCase();
  return Boolean(reserved) && email.trim().toLowerCase() === reserved;
}

export type PortalProvisionResult = "created" | "exists" | "email-taken" | "skipped";

/**
 * Creates the portal admin once. A person who already uses the address is left
 * unchanged: the role is never copied onto them from the email.
 * The password is hashed and is not written back onto the returned state.
 */
export function provisionPortalAdmin(
  state: DemoState,
  config: { email: string; password: string } | null,
): PortalProvisionResult {
  if (!config?.email || !config.password) return "skipped";
  const email = config.email.trim().toLowerCase();
  const existing = state.users.find((user) => user.id === PORTAL_ADMIN_USER_ID);
  if (existing) {
    if (existing.platformRole !== "portal_admin") existing.platformRole = "portal_admin";
    return "exists";
  }
  const emailOwner = state.users.find((user) => user.email.toLowerCase() === email);
  if (emailOwner) return "email-taken";
  const now = new Date().toISOString();
  state.users.push({
    id: PORTAL_ADMIN_USER_ID,
    email,
    name: "Matchbase Admin",
    platformRole: "portal_admin",
    mustChangePassword: true,
    createdAt: now,
    isDemo: false,
  });
  state.credentials.push({ userId: PORTAL_ADMIN_USER_ID, passwordHash: hashPassword(config.password) });
  return "created";
}

/** Reads the gitignored env and provisions the demo account. Never logs the password. */
export function ensurePortalAdmin(state: DemoState): PortalProvisionResult {
  const email = env.PORTAL_ADMIN_EMAIL;
  const password = env.PORTAL_ADMIN_PASSWORD;
  if (!email || !password) return "skipped";
  const result = provisionPortalAdmin(state, { email, password });
  if (result === "email-taken") {
    console.warn("[portal-admin] Portal admin was not provisioned because that email already belongs to another account.");
  }
  return result;
}

const provisionFlag = globalThis as unknown as { __matchbasePortalProvisioned?: boolean };

/**
 * Supabase Auth bootstrap. Runs only when both env values are set.
 * An address that already has a profile is not promoted to portal admin.
 */
export async function ensureSupabasePortalAdmin(attemptedEmail: string): Promise<void> {
  if (dataMode() !== "supabase" || provisionFlag.__matchbasePortalProvisioned) return;
  const email = env.PORTAL_ADMIN_EMAIL?.toLowerCase();
  const password = env.PORTAL_ADMIN_PASSWORD;
  if (!email || !password || !isSolePortalEmail(email) || attemptedEmail.trim().toLowerCase() !== email) return;
  try {
    const service = serviceClient();
    const { data: existing, error: lookupError } = await service.from("profiles").select("id, platform_role").eq("email", email).maybeSingle();
    if (lookupError) return;
    if (existing) {
      provisionFlag.__matchbasePortalProvisioned = true;
      return;
    }
    const { data, error } = await service.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { name: "Matchbase Admin" },
    });
    if (error || !data.user) return;
    const { error: updateError } = await service
      .from("profiles")
      .update({ platform_role: "portal_admin", must_change_password: true, name: "Matchbase Admin" })
      .eq("id", data.user.id);
    if (!updateError) provisionFlag.__matchbasePortalProvisioned = true;
  } catch {
    // Sign-in still requires the role on the profile. A failed bootstrap grants nothing.
  }
}

export function rotatePortalPassword(
  state: DemoState,
  userId: string,
  currentPassword: string,
  nextPassword: string,
): { ok: true } | { ok: false; error: string } {
  const user = state.users.find((item) => item.id === userId);
  if (!user || user.platformRole !== "portal_admin") return { ok: false, error: "This account cannot change that password." };
  const cred = state.credentials.find((item) => item.userId === userId);
  if (!cred || !verifyPassword(currentPassword, cred.passwordHash)) return { ok: false, error: "That password didn't match." };
  if (verifyPassword(nextPassword, cred.passwordHash)) return { ok: false, error: "Choose a different password." };
  cred.passwordHash = hashPassword(nextPassword);
  user.mustChangePassword = false;
  return { ok: true };
}
