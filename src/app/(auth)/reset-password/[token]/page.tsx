import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ResetPasswordPanel } from "@/components/auth/reset-password-form";
import { readPasswordReset, resetPath } from "@/server/auth/password-reset";
import { dataMode } from "@/server/db/mode";
import { userClient } from "@/server/supabase/clients";

export const metadata: Metadata = { title: "Create a new password", referrer: "no-referrer", robots: { index: false } };

export default async function ResetPasswordPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ site?: string; invalid?: string }> }) {
  const { token } = await params;
  if (token === "live" && dataMode() !== "demo") {
    // Reached from /auth/recovery with a Supabase recovery session.
    const sp = await searchParams;
    const { data } = sp.invalid ? { data: { user: null } } : await (await userClient()).auth.getUser();
    return <ResetPasswordPanel site={sp.site === "employer" ? "employer" : "seeker"} token="live" valid={!!data.user} />;
  }
  const pending = readPasswordReset(token);
  if (pending?.site === "employer") redirect(resetPath("employer", token));
  return <ResetPasswordPanel site="seeker" token={token} valid={pending?.site === "seeker"} />;
}
