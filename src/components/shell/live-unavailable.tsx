import Link from "next/link";
import { Construction } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/misc";
import { brand } from "@/config/brand";
import { dataMode } from "@/server/db/mode";

/** True when this deployment serves real accounts from Supabase rather than the local demo store. */
export function isLiveData(): boolean {
  return dataMode() !== "demo";
}

/**
 * Shown instead of a page whose data has not moved to the live database yet.
 * Keeps the live site from failing with a server error, and says so plainly.
 */
export function LiveUnavailable({ feature, backHref = "/employer/dashboard", backLabel = "Back to dashboard" }: { feature: string; backHref?: string; backLabel?: string }) {
  return (
    <EmptyState
      icon={<Construction aria-hidden />}
      title={`${feature} isn't available on live accounts yet`}
      description={
        <>
          This part of {brand.name} still runs on demonstration data only, so it is switched off for real accounts until it is connected to the live database. Questions: {brand.supportEmail}
        </>
      }
      action={
        <Button asChild variant="secondary">
          <Link href={backHref}>{backLabel}</Link>
        </Button>
      }
    />
  );
}
