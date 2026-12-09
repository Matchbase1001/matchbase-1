"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { audit } from "@/server/services/audit";
import { dataMode } from "@/server/db/mode";
import { commit, db } from "@/server/demo/store";
import { getSessionUser } from "@/server/auth/session";
import { PORTAL_HOME, rotatePortalPassword } from "@/server/auth/portal-admin";
import { isSolePortalEmail } from "@/server/auth/supabase-oauth";
import { serviceClient, userClient } from "@/server/supabase/clients";
import { rateLimit } from "@/server/util/rate-limit";

export type PortalPasswordState = { error?: string; fieldErrors?: Record<string, string> } | undefined;

const schema = z
  .object({
    currentPassword: z.string().min(1, "Enter your current password"),
    password: z.string().min(10, "Use at least 10 characters").max(200),
    confirmPassword: z.string().min(1, "Confirm your password"),
  })
  .refine((value) => value.password === value.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match",
  });

export async function changePortalPassword(_prev: PortalPasswordState, form: FormData): Promise<PortalPasswordState> {
  const session = await getSessionUser();
  if (!session || session.user.platformRole !== "portal_admin") redirect("/login");
  if (dataMode() === "supabase" && !isSolePortalEmail(session.user.email)) redirect("/login");
  const limit = rateLimit(`portal-password:${session.user.id}`, 5, 10 * 60_000);
  if (!limit.ok) return { error: "Too many attempts. Please wait a few minutes and try again." };

  const parsed = schema.safeParse({
    currentPassword: String(form.get("currentPassword") ?? ""),
    password: String(form.get("password") ?? ""),
    confirmPassword: String(form.get("confirmPassword") ?? ""),
  });
  if (!parsed.success) {
    return { fieldErrors: Object.fromEntries(parsed.error.issues.map((issue) => [String(issue.path[0]), issue.message])) };
  }

  if (dataMode() === "supabase") {
    const sb = await userClient();
    const { error: signError } = await sb.auth.signInWithPassword({
      email: session.user.email,
      password: parsed.data.currentPassword,
    });
    if (signError) return { error: "That password didn't match." };
    if (parsed.data.password === parsed.data.currentPassword) return { error: "Choose a different password." };
    const { error: updateError } = await sb.auth.updateUser({ password: parsed.data.password });
    if (updateError) return { error: "Could not update the password. Try again." };
    const { error: flagError } = await serviceClient()
      .from("profiles")
      .update({ must_change_password: false })
      .eq("id", session.user.id)
      .eq("platform_role", "portal_admin");
    if (flagError) return { error: "Could not update the password. Try again." };
    redirect(PORTAL_HOME);
  }

  const result = rotatePortalPassword(db(), session.user.id, parsed.data.currentPassword, parsed.data.password);
  if (!result.ok) return { error: result.error };
  audit({
    actorId: session.user.id,
    action: "portal_admin.password_changed",
    targetType: "user",
    targetId: session.user.id,
  });
  commit();
  redirect(PORTAL_HOME);
}
