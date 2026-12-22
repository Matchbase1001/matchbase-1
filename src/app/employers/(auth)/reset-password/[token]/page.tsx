import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ResetPasswordPanel } from "@/components/auth/reset-password-form";
import { readPasswordReset, resetPath } from "@/server/auth/password-reset";
import { dataMode } from "@/server/db/mode";

export const metadata: Metadata = { title: "Create a new password", referrer: "no-referrer", robots: { index: false } };

export default async function EmployerResetPasswordPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ invalid?: string }>;
}) {
  const { token } = await params;
  if (token === "live" && dataMode() !== "demo") {
    const sp = await searchParams;
    redirect(`/reset-password/live?site=employer${sp.invalid ? "&invalid=1" : ""}`);
  }
  const pending = readPasswordReset(token);
  if (pending?.site === "seeker") redirect(resetPath("seeker", token));
  return <ResetPasswordPanel site="employer" token={token} valid={pending?.site === "employer"} />;
}
