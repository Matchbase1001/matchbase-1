import Link from "next/link";
import { LogOut } from "lucide-react";
import { verificationStatus } from "@/lib/abn/legitimacy";
import { BetaModeControl } from "@/components/admin-portal/beta-mode";
import { dataMode } from "@/server/db/mode";
import { db } from "@/server/demo/store";
import { listLiveOrganisations } from "@/server/queries/live-org";
import { Logo } from "@/components/brand/logo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { logout } from "@/server/actions/auth";
import { isBetaMode } from "@/server/beta/mode";
import { requirePlatformAdmin } from "@/server/auth/session";
import { perfLog, perfStart } from "@/server/perf-log";

/** The platform admin shell reads the session cookie on every request. */
export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  const started = perfStart();
  try {
  const user = await requirePlatformAdmin();
  const beta = await isBetaMode();
  const reviewCount =
    dataMode() === "supabase"
      ? (await listLiveOrganisations()).filter((o) => verificationStatus(o) === "pending_review").length
      : db().organisations.filter((o) => verificationStatus(o) === "pending_review").length;
  return (
    <div className="min-h-dvh bg-background">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-4 px-6">
          <div className="flex items-center gap-3">
            <Logo href="/admin" />
            <Badge tone="navy">Platform admin</Badge>
            <nav aria-label="Admin" className="ml-3 hidden items-center gap-1 text-sm sm:flex">
              <Link href="/admin" className="rounded-md px-2.5 py-1.5 text-muted-foreground hover:bg-neutral-bg hover:text-foreground">
                Overview
              </Link>
              <Link href="/admin/employment-reviews" className="rounded-md px-2.5 py-1.5 text-muted-foreground hover:bg-neutral-bg hover:text-foreground">
                Employment evidence
              </Link>
              <Link href="/admin/businesses" className="rounded-md px-2.5 py-1.5 text-muted-foreground hover:bg-neutral-bg hover:text-foreground">
                Business reviews
                {reviewCount ? (
                  <Badge tone="warning" className="ml-1.5">
                    {reviewCount}
                  </Badge>
                ) : null}
              </Link>
            </nav>
          </div>
          <div className="flex items-center gap-3 text-sm text-muted-foreground">
            <BetaModeControl key={beta ? "on" : "off"} enabled={beta} />
            <span className="hidden sm:inline">{user.name}</span>
            <form action={logout}>
              <Button type="submit" variant="ghost" size="sm">
                <LogOut aria-hidden /> Sign out
              </Button>
            </form>
          </div>
        </div>
      </header>
      <main id="main" className="mx-auto max-w-7xl px-6 py-8">
        {children}
      </main>
    </div>
  );
  } finally {
    perfLog("layout.admin", started);
  }
}
