import { Search } from "lucide-react";
import { env } from "@/config/env";
import { EmployerMobileNav, EmployerSidebar, type NavKey } from "@/components/shell/employer-sidebar";
import { NotificationsBell, OrgSwitcher, UserMenu } from "@/components/shell/topbar-menus";
import { ThemeToggle } from "@/components/theme";
import { ORG_ROLE_LABELS } from "@/lib/domain/labels";
import { requireEmployer } from "@/server/auth/session";
import { DEMO_IDS } from "@/server/demo/seed";
import { db } from "@/server/demo/store";

const PERSONA_BY_USER: Record<string, string> = {
  [DEMO_IDS.maya]: "owner",
  [DEMO_IDS.daniel]: "recruiter",
  [DEMO_IDS.priya]: "hiring_manager",
};

export default async function EmployerLayout({ children }: LayoutProps<"/employer">) {
  const ctx = await requireEmployer();
  const locked: NavKey[] = [];
  if (!ctx.hasFeature("what_if_simulator")) locked.push("simulator");
  if (!ctx.hasFeature("workforce_puzzle")) locked.push("workforce");
  if (!ctx.hasFeature("marketplace_discovery")) locked.push("talent-pool");
  const hidden: NavKey[] = [];
  if (!ctx.can("billing:manage")) hidden.push("billing");
  if (!ctx.can("settings:manage")) hidden.push("settings");
  if (!ctx.can("workforce:run")) hidden.push("workforce");
  if (!ctx.can("scenarios:run")) hidden.push("simulator");
  if (!ctx.can("marketplace:search")) hidden.push("talent-pool");

  const notifications = db()
    .notifications.filter((n) => n.userId === ctx.user.id)
    .slice(0, 20)
    .map((n) => ({ id: n.id, title: n.title, body: n.body, href: n.href, createdAt: n.createdAt, read: !!n.readAt }));

  return (
    <div className="flex min-h-screen bg-background">
      <EmployerSidebar locked={locked} hidden={hidden} orgName={ctx.org.name} planName={ctx.plan.name} />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-border bg-surface/95 px-4 backdrop-blur sm:px-6">
          <OrgSwitcher current={{ id: ctx.org.id, name: ctx.org.name }} orgs={ctx.memberships.map((m) => ({ id: m.org.id, name: m.org.name, role: ORG_ROLE_LABELS[m.member.role] }))} />
          <form action="/employer/candidates" role="search" className="relative max-w-md flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <label htmlFor="global-search" className="sr-only">
              Search candidates
            </label>
            <input
              id="global-search"
              name="q"
              type="search"
              placeholder="Search candidates by name, skill or job…"
              className="h-9 w-full rounded-md border border-border bg-surface-subtle pr-3 pl-8 text-sm placeholder:text-muted-foreground focus-visible:border-primary focus-visible:bg-surface focus-visible:outline-2 focus-visible:outline-primary/30"
            />
          </form>
          <div className="ml-auto flex items-center gap-1">
            <ThemeToggle />
            <NotificationsBell items={notifications} />
            <UserMenu
              name={ctx.user.name}
              email={ctx.user.email}
              subtitle={`${ORG_ROLE_LABELS[ctx.member.role]} · ${ctx.org.name}`}
              demo={env.APP_DATA_MODE === "demo" && ctx.user.isDemo}
              currentPersona={PERSONA_BY_USER[ctx.user.id]}
            />
          </div>
        </header>
        <EmployerMobileNav hidden={hidden} />
        <main id="main" className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {children}
        </main>
      </div>
    </div>
  );
}
