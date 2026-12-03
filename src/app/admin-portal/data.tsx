import "server-only";

import { redirect } from "next/navigation";
import { EmptyState } from "@/components/ui/misc";
import { PORTAL_PASSWORD } from "@/server/auth/portal-admin";
import { requirePortalAdmin } from "@/server/auth/session";
import { dataMode } from "@/server/db/mode";
import { db } from "@/server/demo/store";
import type { DemoState } from "@/server/demo/state";

/** Existing portal session, after the required password change. */
export async function requirePortalReady() {
  const user = await requirePortalAdmin();
  if (user.mustChangePassword) redirect(PORTAL_PASSWORD);
  return user;
}

export function portalRecords(): DemoState | null {
  if (dataMode() === "supabase") return null;
  return db();
}

export function PortalUnavailable() {
  return (
    <EmptyState
      title="Admin records are not connected"
      description="This portal reads the local Matchbase records. A Supabase query layer for these sections has not been added."
    />
  );
}
