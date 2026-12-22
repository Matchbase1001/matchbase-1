import { LogOut } from "lucide-react";
import { BetaModeControl } from "@/components/admin-portal/beta-mode";
import { PortalNav } from "@/components/admin-portal/nav";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { logout } from "@/server/actions/auth";
import { requirePortalAdmin } from "@/server/auth/session";
import { isBetaMode } from "@/server/beta/mode";
import { perfLog, perfStart } from "@/server/perf-log";

/** The admin portal shell reads the session cookie on every request. */
export const dynamic = "force-dynamic";

export default async function PortalLayout({ children }: LayoutProps<"/admin-portal">) {
  const started = perfStart();
  try {
  const user = await requirePortalAdmin();
  const beta = await isBetaMode();
  return (
    <div className="flex min-h-dvh bg-background">
      <aside className="flex w-60 shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground">
        <div className="flex h-14 items-center px-4">
          <Logo href="/admin-portal" inverted />
        </div>
        <PortalNav />
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="relative flex h-14 items-center justify-between gap-4 border-b border-border bg-surface px-6">
          <p className="text-sm font-semibold text-foreground">Admin Portal</p>
          <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
            <BetaModeControl key={beta ? "on" : "off"} enabled={beta} />
          </div>
          <div className="flex items-center gap-3">
            <span className="truncate text-sm text-muted-foreground">{user.name}</span>
            <form action={logout}>
              <Button type="submit" variant="ghost" size="sm">
                <LogOut aria-hidden /> Sign out
              </Button>
            </form>
          </div>
        </header>
        <main id="main" className="flex-1 px-6 py-8">
          {children}
        </main>
      </div>
    </div>
  );
  } finally {
    perfLog("layout.admin-portal", started);
  }
}
