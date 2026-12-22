"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { confirmPasswordError } from "@/lib/signup-validation";
import { hashPassword } from "@/server/auth/password";
import { consumePasswordReset, issuePasswordReset, resetPath, type ResetSite } from "@/server/auth/password-reset";
import { endSession } from "@/server/auth/session";
import { signupCodeDeliveryAvailable } from "@/server/auth/signup-code";
import { commit, db } from "@/server/demo/store";
import { brand } from "@/config/brand";
import { passwordResetEmailHref, passwordResetRedirectTo } from "@/lib/auth/password-recovery";
import { dataMode } from "@/server/db/mode";
import { serviceClient, userClient } from "@/server/supabase/clients";
import { audit } from "@/server/services/audit";
import { passwordResetEmailReady, sendPasswordResetEmail } from "@/server/services/password-reset-email";
import { rateLimit } from "@/server/util/rate-limit";

export type ResetRequestState =
  | {
      error?: string;
      fieldErrors?: Record<string, string>;
      /** Shown after a request. demoPath is only set for demo delivery — it is not emailed. */
      sent?: { email: string; demoPath?: string };
    }
  | undefined;

export type ResetCompleteState = { error?: string; fieldErrors?: Record<string, string> } | undefined;

const REQUESTS_PER_EMAIL = 5;
const REQUESTS_PER_IP = 20;
const REQUEST_WINDOW_MS = 10 * 60_000;

function parseSite(value: FormDataEntryValue | null): ResetSite | null {
  return value === "seeker" || value === "employer" ? value : null;
}

export async function requestPasswordReset(_prev: ResetRequestState, form: FormData): Promise<ResetRequestState> {
  const site = parseSite(form.get("site"));
  if (!site) return { error: "Open the reset page from the sign-in screen and try again." };

  const email = String(form.get("email") ?? "")
    .trim()
    .toLowerCase();
  const parsed = z.email("Enter a valid email address").safeParse(email);
  if (!parsed.success) return { fieldErrors: { email: parsed.error.issues[0]?.message ?? "Enter a valid email address" } };

  const live = dataMode() !== "demo";
  if (!live) {
    const delivery = signupCodeDeliveryAvailable();
    if (!delivery.ok) return { error: delivery.error };
  }

  const headerList = await headers();
  const ip = headerList.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (!rateLimit(`password-reset:${email}`, REQUESTS_PER_EMAIL, REQUEST_WINDOW_MS).ok || !rateLimit(`password-reset-ip:${ip}`, REQUESTS_PER_IP, REQUEST_WINDOW_MS).ok) {
    return { error: "Too many reset links requested. Please wait a few minutes and try again." };
  }

  if (live) {
    // The answer stays the same whether or not the account exists.
    if (passwordResetEmailReady().ok) {
      const generated = await serviceClient().auth.admin.generateLink({
        type: "recovery",
        email,
        options: { redirectTo: passwordResetRedirectTo(site, headerList, brand.siteUrl) },
      });
      if (generated.error) {
        if (generated.error.status !== 404 && !/user not found/i.test(generated.error.message)) {
          console.error("[password-reset] recovery link failed", generated.error.message);
          return { error: "We couldn't send the reset email. Please try again in a moment." };
        }
        return { sent: { email } };
      }
      const tokenHash = generated.data.properties?.hashed_token;
      if (!tokenHash) {
        console.error("[password-reset] recovery link missing token");
        return { error: "We couldn't send the reset email. Please try again in a moment." };
      }
      const delivered = await sendPasswordResetEmail(email, passwordResetEmailHref(site, headerList, brand.siteUrl, tokenHash));
      if (!delivered.ok) return { error: delivered.error };
      return { sent: { email } };
    }

    const { error } = await (await userClient()).auth.resetPasswordForEmail(email, { redirectTo: passwordResetRedirectTo(site, headerList, brand.siteUrl) });
    if (error && error.status !== 404) {
      console.error("[password-reset] Supabase reset email failed", error.message);
      if (error.status === 429 || /rate limit/i.test(error.message)) {
        return { error: "Too many reset emails were sent just now. Please wait a few minutes and try again." };
      }
      return { error: "We couldn't send the reset email. Please try again in a moment." };
    }
    return { sent: { email } };
  }
  const user = db().users.find((u) => u.email.toLowerCase() === email);
  const demoPath = user ? resetPath(site, issuePasswordReset(user.id, site)) : undefined;
  return { sent: { email, demoPath } };
}

function passwordFieldErrors(password: string, confirmPassword: string): Record<string, string> {
  const fieldErrors: Record<string, string> = {};
  if (password.length < 10) fieldErrors.password = "Use at least 10 characters";
  else if (password.length > 200) fieldErrors.password = "Use at most 200 characters";
  const confirmError = confirmPasswordError(password, confirmPassword);
  if (confirmError) fieldErrors.confirmPassword = confirmError;
  return fieldErrors;
}

export async function completePasswordReset(_prev: ResetCompleteState, form: FormData): Promise<ResetCompleteState> {
  const token = String(form.get("token") ?? "");
  const password = String(form.get("password") ?? "");
  const confirmPassword = String(form.get("confirmPassword") ?? "");
  const fieldErrors = passwordFieldErrors(password, confirmPassword);
  if (Object.keys(fieldErrors).length > 0) return { fieldErrors };

  if (token === "live" && dataMode() !== "demo") {
    const sb = await userClient();
    const { data } = await sb.auth.getUser();
    if (!data.user) return { error: "This reset link is invalid or has expired. Request a new one." };
    const { error } = await sb.auth.updateUser({ password });
    if (error) return { error: error.message.includes("different") ? "Choose a password you haven't used for this account." : "Your password couldn't be changed. Request a new reset link." };
    audit({ actorId: data.user.id, action: "auth.password_reset", targetType: "user", targetId: data.user.id });
    await sb.auth.signOut({ scope: "others" });
    await sb.auth.signOut({ scope: "local" });
    await endSession();
    redirect(String(form.get("site")) === "employer" ? "/employers/login?reset=1" : "/login?reset=1");
  }

  const pending = consumePasswordReset(token);
  if (!pending) return { error: "This reset link is invalid or has expired. Request a new one." };

  const state = db();
  const user = state.users.find((u) => u.id === pending.userId);
  if (!user) return { error: "This reset link is invalid or has expired. Request a new one." };

  const passwordHash = hashPassword(password);
  const cred = state.credentials.find((c) => c.userId === user.id);
  if (cred) cred.passwordHash = passwordHash;
  else state.credentials.push({ userId: user.id, passwordHash });
  audit({ actorId: user.id, action: "auth.password_reset", targetType: "user", targetId: user.id });
  commit();
  await endSession();
  redirect(pending.site === "employer" ? "/employers/login?reset=1" : "/login?reset=1");
}
