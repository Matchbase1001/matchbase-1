import { Suspense } from "react";
import { WelcomeGate } from "@/components/auth/welcome-gate";
import { env } from "@/config/env";
import { MessagingDock } from "@/components/messaging/messaging-dock";
import { EmployerGlobalSearch } from "@/components/shell/employer-global-search";
import { EmployerMobileNav, EmployerSidebar, type BadgeKey, type NavKey } from "@/components/shell/employer-sidebar";
import { NotificationsBell, OrgSwitcher, UserMenu } from "@/components/shell/topbar-menus";
import { ThemeToggle } from "@/components/theme";
import { resolveAccess } from "@/lib/access/member-access";
import { employerNotificationSection, isEmployerInboxNotification } from "@/lib/chat/employer-notifications";
import { isConversationUnreadForEmployer } from "@/lib/chat/inbox";
import { memberHasTeamsManageAccess, orgProductEntitlements, productsAvailableToMember } from "@/lib/products/access";
import { hasWorkPortalMembership, TEAMS_MY_WORK_HOME } from "@/lib/products/routing";
import type { ProductId } from "@/lib/products/types";
import { canSeeJob, requireEmployer } from "@/server/auth/session";
import { loadManageWorkspace } from "@/server/queries/manage-workspace";
import { isTeamsManagePath } from "@/lib/products/routing";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { dataMode } from "@/server/db";
import { DEMO_IDS } from "@/server/demo/seed";
import { db } from "@/server/demo/store";
import { messagingDockFor } from "@/server/queries/messaging-dock";
import { loadHiringChatContext, loadTeamAuthSnapshot } from "@/server/queries/messaging-auth";
import { listEmploymentsForUser, listNotificationsForUser } from "@/server/queries/workplace";
import { listConversations, listTeamConversationsForOrg } from "@/server/services/chat";
import { canAccessRoomOnSnapshot, unreadTeamCount } from "@/server/services/team-chat";
import { perfLog, perfStart } from "@/server/perf-log";

/** The employer shell reads the session cookie on every request. */
export const dynamic = "force-dynamic";

const ACCOUNT_BY_USER: Record<string, string> = {
  [DEMO_IDS.maya]: "owner",
  [DEMO_IDS.daniel]: "recruiter",
  [DEMO_IDS.priya]: "hiring_manager",
  [DEMO_IDS.andy]: "hybe_owner",
};

export default async function EmployerLayout({ children }: LayoutProps<"/employer">) {
  const started = perfStart();
  try {
  const ctx = await requireEmployer();
  const mode = dataMode();
  const manage = await loadManageWorkspace(ctx.org);
  const headerList = await headers();
  const pathname = headerList.get("x-pathname") ?? "";
  if (
    manage.needsCreate &&
    pathname &&
    isTeamsManagePath(pathname) &&
    pathname !== "/employer/teams" &&
    !pathname.startsWith("/employer/workspaces")
  ) {
    redirect("/employer/teams");
  }
  const locked: NavKey[] = [];
  if (!ctx.hasFeature("marketplace_discovery")) locked.push("talent-pool");
  const hidden: NavKey[] = [];
  if (!ctx.can("team:manage")) hidden.push("team");
  if (!ctx.can("billing:manage")) hidden.push("billing");
  if (!ctx.can("settings:manage")) {
    hidden.push("settings");
    hidden.push("details");
  }
  if (!ctx.can("marketplace:search")) hidden.push("talent-pool");
  if (!ctx.can("analytics:view")) hidden.push("analytics");
  if (!ctx.can("roster:view")) hidden.push("roster");
  if (!ctx.can("payroll:view")) hidden.push("sales");
  if (
    !ctx.can("requests:submit") &&
    !ctx.can("requests:approve") &&
    !ctx.can("roster:view") &&
    !ctx.can("onboarding:review") &&
    !ctx.can("payroll:view") &&
    !ctx.can("timesheets:approve")
  ) {
    hidden.push("requests");
  }
  if (!ctx.can("employees:view")) hidden.push("employees");
  if (!ctx.can("timesheets:approve") && !ctx.can("timesheets:create")) {
    hidden.push("timesheets");
    hidden.push("time");
  }
  if (!ctx.can("payroll:view")) hidden.push("payroll");

  const entitlements = orgProductEntitlements(ctx.org);
  const availableProducts: ProductId[] = productsAvailableToMember({
    entitlements,
    permissions: ctx.access.permissions,
  });
  // Product surfaces are selected via availableProducts (sidebar switcher), not by
  // hiding shared keys like "messages" that exist in both products.

  // Production never reads the demo store for shell chrome.
  const canViewApplications = ctx.can("applications:view");
  const [allNotifications, conversations, snap, rooms, employments] = await Promise.all([
    mode === "demo" ? Promise.resolve(db().notifications.filter((n) => n.userId === ctx.user.id)) : listNotificationsForUser(ctx.user.id),
    canViewApplications ? listConversations({ orgId: ctx.org.id }) : Promise.resolve([]),
    loadTeamAuthSnapshot(ctx.org.id),
    listTeamConversationsForOrg(ctx.org.id),
    listEmploymentsForUser(ctx.user.id, { candidateId: ctx.user.candidateId }),
  ]);
  const canSeeWorkplaceAlerts =
    memberHasTeamsManageAccess(ctx.access.permissions) || ctx.can("employees:view") || ctx.can("roster:view");
  // Filter BEFORE serialising — hiring-only members must not receive workplace/payroll bodies.
  const inboxNotifications = allNotifications
    .filter((n) => isEmployerInboxNotification(n))
    .filter((n) => canSeeWorkplaceAlerts || employerNotificationSection(n) !== "workplace");
  const notifications = inboxNotifications.slice(0, 20).map((n) => ({
    id: n.id,
    title: n.title,
    body: ("redactedBody" in n && typeof n.redactedBody === "string" && n.redactedBody) || n.body,
    href: n.href,
    createdAt: n.createdAt,
    read: !!n.readAt,
  }));

  const unreadBySection = inboxNotifications.reduce(
    (acc, n) => {
      if (n.readAt) return acc;
      const section = employerNotificationSection(n);
      if (section === "hiring") acc.hiring += 1;
      else if (canSeeWorkplaceAlerts) acc.workplace += 1;
      return acc;
    },
    { hiring: 0, workplace: 0 },
  );

  let unreadMessages = 0;
  let unreadTeam = 0;
  let sets: import("@/lib/domain/types").PermissionSet[] = [];
  if (mode === "demo") {
    sets = db().permissionSets ?? [];
  }

  if (canViewApplications) {
    const chatContexts = await Promise.all(conversations.map((c) => loadHiringChatContext(c.orgId, c.candidateId)));
    conversations.forEach((c, i) => {
      const chatCtx = chatContexts[i];
      if (!chatCtx || !canSeeJob(ctx, chatCtx.job ?? undefined)) return;
      if (isConversationUnreadForEmployer(c, new Set(chatCtx.orgMemberUserIds))) unreadMessages += 1;
    });
  }

  unreadTeam = rooms
    .filter((c) => canAccessRoomOnSnapshot(snap, c, ctx.user.id))
    .reduce((sum, c) => sum + unreadTeamCount(c, ctx.user.id), 0);

  const badges: Partial<Record<BadgeKey, number>> = {
    ...(unreadMessages ? { messages: unreadMessages } : {}),
    ...(unreadTeam ? { teamMessages: unreadTeam } : {}),
    ...(unreadBySection.hiring ? { hiringNotifications: unreadBySection.hiring } : {}),
    ...(unreadBySection.workplace ? { workplaceNotifications: unreadBySection.workplace } : {}),
  };
  const dock = await messagingDockFor(ctx);
  const hasMyWork = hasWorkPortalMembership(employments.map((employment) => employment.status));

  return (
    <div className="flex min-h-screen bg-background">
      <Suspense fallback={<aside className="sticky top-0 hidden h-screen w-60 shrink-0 border-r border-sidebar-border bg-sidebar lg:block" aria-hidden />}>
        <EmployerSidebar
          locked={locked}
          hidden={hidden}
          orgName={ctx.org.name}
          planName={ctx.plan.name}
          userId={ctx.user.id}
          badges={badges}
          availableProducts={availableProducts.length ? availableProducts : entitlements.hiring ? ["hiring"] : entitlements.teams ? ["teams"] : ["hiring"]}
          workplaces={(ctx.org.workplaces ?? []).map((item) => ({ id: item.id, label: item.label }))}
          selectedWorkspaceId={manage.workplace?.id}
        />
      </Suspense>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 min-w-0 items-center gap-2 border-b border-border bg-surface px-3 sm:gap-3 sm:px-6">
          <OrgSwitcher
            current={{ id: ctx.org.id, name: ctx.org.name }}
            orgs={ctx.memberships.map((m) => ({
              id: m.org.id,
              name: m.org.name,
              role: resolveAccess(m.member, sets).label,
            }))}
          />
          <Suspense fallback={<div className="max-w-md flex-1" aria-hidden />}>
            <EmployerGlobalSearch />
          </Suspense>
          <div className="ml-auto flex shrink-0 items-center gap-1">
            <ThemeToggle />
            <NotificationsBell items={notifications} inboxHref="/employer/notifications" />
            <UserMenu
              userId={ctx.user.id}
              name={ctx.user.name}
              email={ctx.user.email}
              subtitle={`${ctx.access.label} · ${ctx.org.name}`}
              showAccounts={(env.APP_DATA_MODE === "demo" || process.env.VERCEL_ENV === "preview") && ctx.user.isDemo}
              currentAccount={ACCOUNT_BY_USER[ctx.user.id]}
              accountHref="/employer/account"
              jobSearchHref={ctx.user.candidateId ? "/candidate/dashboard" : undefined}
              jobSearchSetupHref={!ctx.user.candidateId && hasMyWork ? "/candidate/job-search/setup" : undefined}
              teamsMyWorkHref={hasMyWork ? TEAMS_MY_WORK_HOME : undefined}
            />
          </div>
        </header>
        <Suspense fallback={null}>
          <EmployerMobileNav
            hidden={hidden}
            userId={ctx.user.id}
            badges={badges}
            availableProducts={availableProducts.length ? availableProducts : entitlements.hiring ? ["hiring"] : entitlements.teams ? ["teams"] : ["hiring"]}
            workplaces={(ctx.org.workplaces ?? []).map((item) => ({ id: item.id, label: item.label }))}
            selectedWorkspaceId={manage.workplace?.id}
          />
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
      <WelcomeGate />
    </div>
  );
  } finally {
    perfLog("layout.employer", started);
  }
}
