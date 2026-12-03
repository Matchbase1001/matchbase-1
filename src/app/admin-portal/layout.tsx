import { LogOut } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { logout } from "@/server/actions/auth";
import { requirePortalAdmin } from "@/server/auth/session";

export default async function PortalLayout({ children }: LayoutProps<"/admin-portal">) {
  const user = await requirePortalAdmin();
  return (
    <div className="flex min-h-dvh bg-background">
      <aside className="flex w-60 shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground">
        <div className="flex h-14 items-center px-4">
          <Logo href="/admin-portal" inverted />
        </div>
        <div className="px-4 py-3">
          <p className="text-xs font-medium tracking-wide text-sidebar-muted uppercase">Admin</p>
          <p className="mt-3 text-sm text-sidebar-muted">Sections will be added here.</p>
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center justify-between gap-4 border-b border-border bg-surface px-6">
          <p className="text-sm font-semibold text-foreground">Admin Portal</p>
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
}
