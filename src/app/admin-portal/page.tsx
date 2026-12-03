import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PORTAL_PASSWORD } from "@/server/auth/portal-admin";
import { requirePortalAdmin } from "@/server/auth/session";

export const metadata: Metadata = { title: "Admin portal", robots: { index: false, follow: false } };

export default async function PortalHomePage() {
  const user = await requirePortalAdmin();
  if (user.mustChangePassword) redirect(PORTAL_PASSWORD);
  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="text-3xl font-semibold tracking-tight text-navy">Admin portal</h1>
    </div>
  );
}
