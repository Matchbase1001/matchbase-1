import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ResetPasswordPanel } from "@/components/auth/reset-password-form";
import { readPasswordReset, resetPath } from "@/server/auth/password-reset";

export const metadata: Metadata = { title: "Create a new password", referrer: "no-referrer", robots: { index: false } };

export default async function EmployerResetPasswordPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const pending = readPasswordReset(token);
  if (pending?.site === "seeker") redirect(resetPath("seeker", token));
  return <ResetPasswordPanel site="employer" token={token} valid={pending?.site === "employer"} />;
}
