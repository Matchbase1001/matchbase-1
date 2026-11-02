import { Suspense } from "react";
import { Search } from "lucide-react";
import { env } from "@/config/env";
import { MessagingDock } from "@/components/messaging/messaging-dock";
import { EmployerMobileNav, EmployerSidebar, type BadgeKey, type NavKey } from "@/components/shell/employer-sidebar";
import { NotificationsBell, OrgSwitcher, UserMenu } from "@/components/shell/topbar-menus";
import { ThemeToggle } from "@/components/theme";
import { resolveAccess } from "@/lib/access/member-access";
import { employerNotificationSection, isEmployerInboxNotification } from "@/lib/chat/employer-notifications";
import { isConversationUnreadForEmployer } from "@/lib/chat/inbox";
import { canSeeJob, requireEmployer } from "@/server/auth/session";
import { DEMO_IDS } from "@/server/demo/seed";
import { db } from "@/server/demo/store";
import { messagingDockFor } from "@/server/queries/messaging-dock";
import { listConversations } from "@/server/services/chat";
import { unreadTeamCount, visibleTeamConversations } from "@/server/services/team-chat";

const PERSONA_BY_USER: Record<string, string> = {
  [DEMO_IDS.maya]: "owner",
  [DEMO_IDS.daniel]: "recruiter",
  [DEMO_IDS.priya]: "hiring_manager",
};

export default async function EmployerLayout({ children }: LayoutProps<"/employer">) {
  const ctx = await requireEmployer();
  const state = db();
  const locked: NavKey[] = [];
  if (!ctx.hasFeature("marketplace_discovery")) locked.push("talent-pool");
  const hidden: NavKey[] = [];
  if (!ctx.can("team:manage")) hidden.push("team");
  if (!ctx.can("billing:manage")) hidden.push("billing");
  if (!ctx.can("settings:manage")) hidden.push("settings");
  if (!ctx.can("marketplace:search")) hidden.push("talent-pool");
  if (!ctx.can("analytics:view")) hidden.push("analytics");
  // Messages appears in both workspaces with different content; each page
  // enforces its own access (hiring chats need applications:view, team chat
  // needs active employment/membership), so the item is not hidden here.
  if (!ctx.can("roster:view")) hidden.push("roster");
  if (!ctx.can("requests:submit") && !ctx.can("requests:approve")) hidden.push("requests");
  if (!ctx.can("employees:view")) hidden.push("employees");
  if (!ctx.can("timesheets:approve")) hidden.push("timesheets");
  if (!ctx.can("payroll:view")) hidden.push("payroll");
  const sets = state.permissionSets;

  const inboxNotifications = state.notifications.filter((n) => n.userId === ctx.user.id && isEmployerInboxNotification(n));
  const notifications = inboxNotifications
    .slice(0, 20)
    .map((n) => ({ id: n.id, title: n.title, body: n.body, href: n.href, createdAt: n.createdAt, read: !!n.readAt }));

  const unreadBySection = inboxNotifications.reduce(
    (acc, n) => {
      if (n.readAt) return acc;
      const section = employerNotificationSection(n);
      if (section === "hiring") acc.hiring += 1;
      else acc.workplace += 1;
      return acc;
    },
    { hiring: 0, workplace: 0 },
  );

  const orgMemberIds = new Set(state.members.filter((m) => m.orgId === ctx.org.id).map((m) => m.userId));
  const unreadMessages = ctx.can("applications:view")
    ? listConversations().filter((c) => {
        if (c.orgId !== ctx.org.id) return false;
        const app = state.applications
          .filter((a) => a.orgId === c.orgId && a.candidateId === c.candidateId)
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
        if (!app || !canSeeJob(ctx, state.jobs.find((j) => j.id === app.jobId))) return false;
        return isConversationUnreadForEmployer(c, orgMemberIds);
      }).length
    : 0;
  const unreadTeam = visibleTeamConversations(state, ctx.user.id)
    .filter((c) => c.orgId === ctx.org.id)
    .reduce((sum, c) => sum + unreadTeamCount(c, ctx.user.id), 0);
  const badges: Partial<Record<BadgeKey, number>> = {
    ...(unreadMessages ? { messages: unreadMessages } : {}),
    ...(unreadTeam ? { teamMessages: unreadTeam } : {}),
    ...(unreadBySection.hiring ? { hiringNotifications: unreadBySection.hiring } : {}),
    ...(unreadBySection.workplace ? { workplaceNotifications: unreadBySection.workplace } : {}),
  };
  const dock = messagingDockFor(ctx);

  return (
    <div className="flex min-h-screen bg-background">
      <Suspense fallback={<aside className="sticky top-0 hidden h-screen w-60 shrink-0 border-r border-sidebar-border bg-sidebar lg:block" aria-hidden />}>
        <EmployerSidebar locked={locked} hidden={hidden} orgName={ctx.org.name} planName={ctx.plan.name} badges={badges} />
      </Suspense>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-border bg-surface/95 px-4 backdrop-blur sm:px-6">
          <OrgSwitcher current={{ id: ctx.org.id, name: ctx.org.name }} orgs={ctx.memberships.map((m) => ({ id: m.org.id, name: m.org.name, role: resolveAccess(m.member, sets).label }))} />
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
            <NotificationsBell items={notifications} inboxHref="/employer/notifications" />
            <UserMenu
              name={ctx.user.name}
              email={ctx.user.email}
              subtitle={`${ctx.access.label} · ${ctx.org.name}`}
              demo={env.APP_DATA_MODE === "demo" && ctx.user.isDemo}
              currentPersona={PERSONA_BY_USER[ctx.user.id]}
              accountHref="/employer/account"
            />
          </div>
        </header>
        <Suspense fallback={null}>
          <EmployerMobileNav hidden={hidden} badges={badges} />
        </Suspense>
        <main id="main" className="relative mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 pb-20 sm:px-6 lg:px-8">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 top-0 h-72 bg-[radial-gradient(ellipse_at_top_left,color-mix(in_oklab,var(--primary)_16%,transparent),transparent_55%),radial-gradient(ellipse_at_top_right,color-mix(in_oklab,var(--navy)_10%,transparent),transparent_50%)]"
          />
          <div className="relative">{children}</div>
        </main>
      </div>
      <MessagingDock selfName={dock.selfName} hiring={dock.hiring} workplace={dock.workplace} />
    </div>
  );
}
