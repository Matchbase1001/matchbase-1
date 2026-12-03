import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PortalPasswordForm } from "@/components/admin-portal/password-form";
import { PORTAL_HOME } from "@/server/auth/portal-admin";
import { requirePortalAdmin } from "@/server/auth/session";

export const metadata: Metadata = { title: "Admin portal", robots: { index: false, follow: false } };

export default async function PortalPasswordPage() {
  const user = await requirePortalAdmin();
  if (!user.mustChangePassword) redirect(PORTAL_HOME);
  return <PortalPasswordForm />;
}
