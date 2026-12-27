"use client";

import Link from "next/link";
import { Suspense, useSyncExternalStore } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import {
  BadgeCheck,
  Banknote,
  Briefcase,
  BriefcaseBusiness,
  CalendarClock,
  CalendarDays,
  ChevronsLeft,
  ChevronsRight,
  CircleUserRound,
  ClipboardList,
  Clock,
  Ellipsis,
  House,
  MessagesSquare,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
} from "lucide-react";
import { LogoMark } from "@/components/brand/logo";
import { ProductIdentity, SwitchProductControl, TeamsResponsibilitySwitch } from "@/components/shell/product-switcher";
import { Tooltip } from "@/components/ui/primitives";
import { ME_VIEWS, TEAMS_ME_VIEWS, useVerificationTone, verifyToneStyle } from "@/components/shell/section-subnav";
import type { ProductId } from "@/lib/products/types";
import { isSharedCandidateAccountPath, TEAMS_LOCKED_MESSAGE } from "@/lib/products/routing";
import { PRODUCT_PREF_KEY } from "@/lib/products/types";
import { cn } from "@/lib/utils";

/**
 * Product vs personal contexts (not three competing tab sets):
 *  - Matchbase Teams → My work: Home · Schedule · Pay · Messages · More
 *  - Matchbase Hiring: Home · Find work · Messages · Me
 *  - Teams → Manage team: employer shell (when the person also has management access)
 * Alerts live in the header bell.
 */
export type CandidateStage = "seeking" | "getting_started" | "working";
export type CandidateSection = "jobsearch" | "myjob";

/** Live product cookie, so Settings and Privacy keep the side the person just used. */
function readCandidateProductPref(fallback: ProductId): ProductId {
  if (typeof document === "undefined") return fallback;
  const cookie = document.cookie
    .split("; ")
    .find((part) => part.startsWith(`${PRODUCT_PREF_KEY}=`))
    ?.slice(PRODUCT_PREF_KEY.length + 1);
  if (cookie === "teams" || cookie === "hiring") return cookie;
  try {
    const stored = window.localStorage.getItem(PRODUCT_PREF_KEY);
    if (stored === "teams" || stored === "hiring") return stored;
  } catch {
    /* storage can be blocked */
  }
  return fallback;
}

function useCandidateProductPref(fallback: ProductId): ProductId {
  return useSyncExternalStore(
    () => () => undefined,
    () => readCandidateProductPref(fallback),
    () => fallback,
  );
}

export const sectionForPath = (pathname: string, search = "", product?: ProductId | null): CandidateSection => {
  const params = new URLSearchParams(search.replace(/^\?/, ""));
  if (pathname.startsWith("/candidate/employee")) return "myjob";
  if (pathname.startsWith("/candidate/notifications") && params.get("section") === "my_job") return "myjob";
  if (pathname.startsWith("/candidate/messages") && params.get("view") === "team") return "myjob";
  if (product === "teams" && isSharedCandidateAccountPath(pathname)) return "myjob";
  return "jobsearch";
};

interface Dest {
  href: string;
  label: string;
  icon: typeof House;
  /** Path prefixes used when active state does not depend on ?view=. */
  prefixes?: string[];
  /** Employee page view id for My Job destinations that share /candidate/employee. */
  view?: string;
  badge?: number;
  /** When set, Messages active state also requires this ?view=. */
  messageView?: string;
  disabled?: boolean;
}

function jobSearchDestinations(badges: { messages: number; invitations: number }): Dest[] {
  return [
    { href: "/candidate/dashboard", label: "Home", icon: House, prefixes: ["/candidate/dashboard"] },
    {
      href: "/candidate/jobs",
      label: "Find work",
      icon: BriefcaseBusiness,
      prefixes: ["/candidate/jobs", "/candidate/applications", "/candidate/invitations", "/candidate/auto-apply"],
      badge: badges.invitations,
    },
    {
      href: "/candidate/messages?view=hiring",
      label: "Messages",
      icon: MessagesSquare,
      prefixes: ["/candidate/messages"],
      messageView: "hiring",
      badge: badges.messages,
    },
    {
      href: "/candidate/profile",
      label: "Me",
      icon: CircleUserRound,
      prefixes: ["/candidate/profile", "/candidate/verify", "/candidate/availability", "/candidate/preferences", "/candidate/privacy", "/candidate/settings"],
    },
  ];
}

/** Desktop / tablet My Job destinations — work-first primary set. */
const MY_JOB_PRIMARY: { view?: string; href?: string; label: string; icon: typeof House }[] = [
  { view: "overview", label: "Home", icon: House },
  { view: "schedule", label: "Schedule", icon: CalendarDays },
  { view: "pay", label: "Pay", icon: Banknote },
  { href: "/candidate/messages?view=team", label: "Messages", icon: MessagesSquare },
  { view: "more", label: "More", icon: Ellipsis },
];

/** Secondary My Job tools reachable from More (and desktop sidebar). */
const MY_JOB_SECONDARY: { view: string; label: string; icon: typeof House }[] = [
  { view: "time", label: "Time & attendance", icon: Clock },
  { view: "timesheets", label: "Timesheets", icon: Clock },
  { view: "requests", label: "Requests", icon: ClipboardList },
  { view: "availability", label: "Availability", icon: CalendarClock },
  { view: "employment", label: "Employment", icon: Briefcase },
];

type CandidateBadges = {
  messages: number;
  invitations: number;
  jobSearchNotifications?: number;
  myJobNotifications?: number;
  /** Shown on Profile while the beta profile reminder is unfinished. */
  profile?: number;
  /** Shown on Availability while the beta availability reminder is unfinished. */
  availability?: number;
};

function myJobBottomDestinations(badges: CandidateBadges, employment?: string | null): Dest[] {
  const emp = employment?.trim() || undefined;
  const job = (view: string) =>
    emp ? `/candidate/employee?employment=${encodeURIComponent(emp)}&view=${view}` : `/candidate/employee?view=${view}`;
  const messages = emp
    ? `/candidate/messages?view=team&employment=${encodeURIComponent(emp)}`
    : "/candidate/messages?view=team";
  return [
    { href: job("overview"), label: "Home", icon: House, view: "overview" },
    { href: job("schedule"), label: "Schedule", icon: CalendarDays, view: "schedule" },
    { href: job("pay"), label: "Pay", icon: Banknote, view: "pay" },
    {
      href: messages,
      label: "Messages",
      icon: MessagesSquare,
      prefixes: ["/candidate/messages"],
      messageView: "team",
      badge: badges.messages,
    },
    { href: job("more"), label: "More", icon: Ellipsis, view: "more" },
  ];
}

function pathMatches(d: Dest, pathname: string): boolean {
  return (d.prefixes ?? []).some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/** Secondary tools that live under More on the phone bottom bar. */
const MORE_VIEWS = new Set(["more", "time", "timesheets", "requests", "availability", "employment", "team"]);

function isDestActive(d: Dest, pathname: string, searchParams: URLSearchParams): boolean {
  if (d.messageView) {
    if (!pathname.startsWith("/candidate/messages")) return false;
    const view = searchParams.get("view");
    // Hiring is the messages default when view is omitted.
    if (d.messageView === "hiring") return view !== "team";
    return view === "team";
  }
  if (d.view) {
    if (!pathname.startsWith("/candidate/employee")) return false;
    const view = searchParams.get("view") ?? "overview";
    if (d.view === "more") return MORE_VIEWS.has(view);
    return view === d.view;
  }
  return pathMatches(d, pathname);
}

function Badge({ count }: { count?: number }) {
  if (!count) return null;
  return (
    <span className="rounded-full bg-warning-bg px-1.5 text-[11px] font-semibold text-warning-fg tabular-nums">
      {count}
      <span className="sr-only"> waiting</span>
    </span>
  );
}

const tabClass = (active: boolean) =>
  cn(
    "flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2.5 text-sm font-medium whitespace-nowrap transition-colors",
    active ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
  );

/**
 * @deprecated Prefer Teams responsibility + account-menu Job Search.
 * Kept for seeking-only users who still flip between empty My work and Job Search during onboarding.
 */
export function CandidateSectionSwitch({ section, showTeams }: { section: CandidateSection; showTeams?: boolean }) {
  if (!showTeams) return null;
  const item = (active: boolean) =>
    cn(
      "flex-1 rounded-md px-3 py-1.5 text-[13px] font-medium whitespace-nowrap transition-colors",
      active ? "bg-surface text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
    );
  return (
    <div role="group" aria-label="Teams responsibility" className="flex shrink-0 gap-1 self-center rounded-lg bg-muted p-1">
      <Link href="/candidate/employee?view=overview" aria-current={section === "myjob" ? "page" : undefined} className={item(section === "myjob")}>
        My work
      </Link>
    </div>
  );
}

function MyJobTabs() {
  const pathname = usePathname();
  const params = useSearchParams();
  const view = params.get("view") ?? "overview";
  const employment = params.get("employment");
  const q = (v: string) => `/candidate/employee?${employment ? `employment=${employment}&` : ""}view=${v}`;
  const messagesHref = employment
    ? `/candidate/messages?view=team&employment=${encodeURIComponent(employment)}`
    : "/candidate/messages?view=team";
  const onTeamMessages = pathname.startsWith("/candidate/messages") && params.get("view") === "team";
  return (
    <>
      {MY_JOB_PRIMARY.map((item) => {
        if (item.href) {
          return (
            <Link key={item.label} href={messagesHref} aria-current={onTeamMessages ? "page" : undefined} className={tabClass(onTeamMessages)}>
              <item.icon className="size-4" aria-hidden /> {item.label}
            </Link>
          );
        }
        const active =
          !onTeamMessages && (item.view === "more" ? MORE_VIEWS.has(view) : view === item.view);
        return (
          <Link key={item.view} href={q(item.view!)} aria-current={active ? "page" : undefined} className={tabClass(active)}>
            <item.icon className="size-4" aria-hidden /> {item.label}
          </Link>
        );
      })}
    </>
  );
}

/* ----------------------- left sidebar (desktop) ----------------------- */

const SIDEBAR_KEY = "mf-candidate-sidebar-collapsed";
const sidebarListeners = new Set<() => void>();
function subscribeSidebar(cb: () => void) {
  sidebarListeners.add(cb);
  return () => sidebarListeners.delete(cb);
}
function getSidebarCollapsed() {
  return typeof window !== "undefined" && window.localStorage.getItem(SIDEBAR_KEY) === "1";
}
function setSidebarCollapsed(v: boolean) {
  window.localStorage.setItem(SIDEBAR_KEY, v ? "1" : "0");
  sidebarListeners.forEach((l) => l());
}

const ME_ICONS: Record<string, typeof House> = {
  "/candidate/profile": CircleUserRound,
  "/candidate/verify": BadgeCheck,
  "/candidate/availability": CalendarClock,
  "/candidate/preferences": SlidersHorizontal,
  "/candidate/privacy": ShieldCheck,
  "/candidate/settings": Settings,
};

/**
 * Desktop left sidebar: product identity on top, then My work or Job Search
 * destinations. Employed people open personal Job Search from the account menu.
 */
export function CandidateSidebar({
  name,
  subtitle,
  userId,
  badges,
  canManageTeams = false,
  teamsUnlocked = false,
  betaMode = false,
  productPref = "hiring",
}: {
  name: string;
  subtitle: string;
  userId: string;
  badges: CandidateBadges;
  stage?: CandidateStage;
  canManageTeams?: boolean;
  betaMode?: boolean;
  /** Employer Hiring access (membership + entitlement) — account-menu link only. */
  canAccessHiring?: boolean;
  /** Active employment on an employer team. Offers and applications do not count. */
  teamsUnlocked?: boolean;
  /** Last candidate product, used so Settings and Privacy keep the current side. */
  productPref?: ProductId;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const verificationTone = useVerificationTone();
  const collapsed = useSyncExternalStore(subscribeSidebar, getSidebarCollapsed, () => false);
  const liveProductPref = useCandidateProductPref(productPref);
  const section = sectionForPath(pathname, searchParams.toString(), teamsUnlocked ? liveProductPref : "hiring");
  const showMyWorkNav = teamsUnlocked && section === "myjob";
  const inTeamsChrome = showMyWorkNav;
  const product: ProductId = inTeamsChrome ? "teams" : "hiring";
  const meViews = inTeamsChrome ? TEAMS_ME_VIEWS : ME_VIEWS;
  const meActiveHref = meViews.filter((i) => pathname === i.href || pathname.startsWith(`${i.href}/`)).sort((a, b) => b.href.length - a.href.length)[0]?.href;

  const itemClass = (active: boolean) =>
    cn(
      "group flex h-9 items-center gap-3 rounded-md px-2.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-white/60",
      active ? "bg-sidebar-accent text-white" : "text-sidebar-muted hover:bg-sidebar-accent/60 hover:text-white",
      collapsed && "justify-center px-0",
    );

  const renderItem = (key: string, href: string, label: string, Icon: typeof House, active: boolean, count?: number, disabled = false) => {
    const tone = href === "/candidate/verify" ? verifyToneStyle(verificationTone) : null;
    if (disabled) {
      const unavailable = `${label} is coming soon`;
      const locked = (
        <span aria-disabled="true" title={unavailable} className={cn(itemClass(false), "cursor-not-allowed text-sidebar-muted/45 hover:bg-transparent hover:text-sidebar-muted/45")}>
          <Icon className="size-[18px] shrink-0" aria-hidden />
          {collapsed ? <span className="sr-only">{label}. Coming soon</span> : (
            <span className="flex min-w-0 flex-1 items-center gap-1.5">
              <span className="truncate">{label}</span>
              <span className="shrink-0 text-[10px] font-medium text-sidebar-muted/80">Coming soon</span>
            </span>
          )}
        </span>
      );
      return <li key={key}>{collapsed ? <Tooltip content={unavailable} side="right">{locked}</Tooltip> : locked}</li>;
    }
    const link = (
      <Link href={href} aria-current={active ? "page" : undefined} className={itemClass(active)}>
        <span className={cn("relative shrink-0", tone?.markOnDark)}>
          <Icon className="size-[18px]" aria-hidden />
          {collapsed && count ? (
            <span className="absolute -top-1.5 -right-1.5 flex size-4 items-center justify-center rounded-full bg-warning-bg text-[9px] font-semibold text-warning-fg tabular-nums">
              {count > 9 ? "9+" : count}
            </span>
          ) : null}
        </span>
        {collapsed ? (
          <span className="sr-only">{label}</span>
        ) : (
          <span className={cn("flex-1 truncate", tone?.markOnDark)}>{label}</span>
        )}
        {tone ? <span className="sr-only">, {tone.label}</span> : null}
        {!collapsed && count ? (
          <span className="rounded-full bg-warning-bg px-1.5 text-[11px] font-semibold text-warning-fg tabular-nums">
            {count}
            <span className="sr-only"> unread</span>
          </span>
        ) : null}
      </Link>
    );
    return <li key={key}>{collapsed ? <Tooltip content={label} side="right">{link}</Tooltip> : link}</li>;
  };

  return (
    <aside
      className={cn(
        "sticky top-0 hidden h-screen shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-[width] duration-200 lg:flex",
        collapsed ? "w-16" : "w-60",
      )}
      aria-label={inTeamsChrome ? "Matchbase Teams" : "Matchbase Hiring"}
    >
      <div className={cn("flex h-14 items-center gap-2.5 border-b border-sidebar-border px-3", collapsed && "justify-center px-0")}>
        <LogoMark className="size-7 shrink-0" />
        {!collapsed ? (
          <div className="min-w-0 flex-1">
            <ProductIdentity current={product} />
            <p className="truncate text-[11px] text-sidebar-muted">
              {name} · {subtitle}
            </p>
          </div>
        ) : (
          <ProductIdentity current={product} collapsed />
        )}
      </div>
      {inTeamsChrome && canManageTeams ? (
        <div className="px-2.5 pt-3">
          <TeamsResponsibilitySwitch current="my_work" showMyWork showManage tone="sidebar" />
        </div>
      ) : null}
      <nav className="flex-1 overflow-y-auto px-2.5 py-3" aria-label={showMyWorkNav ? "My work" : "Matchbase Hiring"}>
        {showMyWorkNav ? (
          <Suspense
            fallback={
              <ul className="space-y-0.5">
                {MY_JOB_PRIMARY.map((v) =>
                  renderItem(v.view ?? v.label, v.href ?? `/candidate/employee?view=${v.view}`, v.label, v.icon, false),
                )}
              </ul>
            }
          >
            <CandidateSidebarMyJobItems collapsed={collapsed} renderItem={renderItem} messagesBadge={badges.messages} betaMode={betaMode} />
          </Suspense>
        ) : (
          <ul className="space-y-0.5">
            {jobSearchDestinations(badges)
              .filter((d) => d.label !== "Me")
              .map((d) => renderItem(d.href, d.href, d.label, d.icon, isDestActive(d, pathname, searchParams), d.badge, d.disabled))}
          </ul>
        )}
        <p className={cn("mt-6 mb-1.5 px-2.5 text-[11px] font-semibold tracking-wider text-sidebar-muted/80 uppercase", collapsed && "sr-only")}>Me</p>
        <ul className="space-y-0.5">
          {meViews.map((i) => renderItem(i.href, i.href, i.label, ME_ICONS[i.href] ?? CircleUserRound, meActiveHref === i.href, i.href === "/candidate/profile" ? badges.profile : i.href === "/candidate/availability" ? badges.availability : undefined, !inTeamsChrome && betaMode && (i.href === "/candidate/verify" || i.href === "/candidate/preferences")))}
        </ul>
      </nav>
      <div className="space-y-1 border-t border-sidebar-border p-2.5">
        <SwitchProductControl
          current={product}
          available={["hiring", "teams"]}
          locked={teamsUnlocked ? undefined : { teams: TEAMS_LOCKED_MESSAGE }}
          userId={userId}
          scope="candidate"
          collapsed={collapsed}
        />
        <button
          type="button"
          onClick={() => setSidebarCollapsed(!collapsed)}
          className={cn(
            "flex h-9 w-full items-center gap-3 rounded-md px-2.5 text-sm text-sidebar-muted hover:bg-sidebar-accent/60 hover:text-white focus-visible:outline-2 focus-visible:outline-white/60",
            collapsed && "justify-center px-0",
          )}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          {collapsed ? <ChevronsRight className="size-[18px]" aria-hidden /> : <ChevronsLeft className="size-[18px]" aria-hidden />}
          {!collapsed ? "Collapse" : null}
        </button>
      </div>
    </aside>
  );
}

function CandidateSidebarMyJobItems({
  collapsed,
  renderItem,
  messagesBadge,
  betaMode = false,
}: {
  collapsed: boolean;
  renderItem: (key: string, href: string, label: string, Icon: typeof House, active: boolean, count?: number, disabled?: boolean) => React.ReactNode;
  messagesBadge?: number;
  betaMode?: boolean;
}) {
  void collapsed;
  const pathname = usePathname();
  const params = useSearchParams();
  const view = params.get("view") ?? "overview";
  const employment = params.get("employment");
  const q = (v: string) => `/candidate/employee?${employment ? `employment=${employment}&` : ""}view=${v}`;
  const messagesHref = employment
    ? `/candidate/messages?view=team&employment=${encodeURIComponent(employment)}`
    : "/candidate/messages?view=team";
  const onTeamMessages = pathname.startsWith("/candidate/messages") && params.get("view") === "team";
  return (
    <ul className="space-y-0.5">
      {MY_JOB_PRIMARY.map((item) => {
        if (item.href) {
          return renderItem(item.label, messagesHref, item.label, item.icon, onTeamMessages, messagesBadge);
        }
        // Desktop lists secondary tools separately — only highlight exact More when on ?view=more.
        return renderItem(item.view!, q(item.view!), item.label, item.icon, !onTeamMessages && view === item.view);
      })}
      <li className="my-2 border-t border-sidebar-border/60" aria-hidden />
      {MY_JOB_SECONDARY.map((item) =>
        renderItem(item.view, q(item.view), item.label, item.icon, !onTeamMessages && view === item.view, undefined, betaMode && item.view === "requests"),
      )}
    </ul>
  );
}

/** Phone and tablet product switch. Desktop uses the sidebar control. */
export function CandidateProductBar({ userId, teamsUnlocked = false, productPref = "hiring" }: { userId: string; teamsUnlocked?: boolean; productPref?: ProductId }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const liveProductPref = useCandidateProductPref(productPref);
  const section = sectionForPath(pathname, searchParams.toString(), teamsUnlocked ? liveProductPref : "hiring");
  const product: ProductId = teamsUnlocked && section === "myjob" ? "teams" : "hiring";
  return (
    <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 py-2 lg:hidden">
      <ProductIdentity current={product} tone="surface" />
      <SwitchProductControl
        current={product}
        available={["hiring", "teams"]}
        locked={teamsUnlocked ? undefined : { teams: TEAMS_LOCKED_MESSAGE }}
        userId={userId}
        scope="candidate"
        tone="surface"
      />
    </div>
  );
}

export function CandidateNav({
  badges,
  stage = "seeking",
  canManageTeams = false,
  betaMode = false,
  productPref = "hiring",
  teamsUnlocked = false,
}: {
  badges: CandidateBadges;
  stage?: CandidateStage;
  canManageTeams?: boolean;
  betaMode?: boolean;
  productPref?: ProductId;
  teamsUnlocked?: boolean;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const liveProductPref = useCandidateProductPref(productPref);
  const section = sectionForPath(pathname, searchParams.toString(), teamsUnlocked ? liveProductPref : "hiring");
  const employed = stage === "working" || stage === "getting_started";
  void betaMode;
  return (
    <div className="-mb-px hidden items-stretch gap-2 md:flex lg:hidden">
      {employed && canManageTeams ? (
        <div className="self-center">
          <TeamsResponsibilitySwitch current={section === "myjob" ? "my_work" : "my_work"} showMyWork showManage />
        </div>
      ) : null}
      <nav aria-label={section === "myjob" ? "My work" : "Job Search"} className="flex gap-1 overflow-x-auto">
        {section === "myjob" ? (
          <Suspense
            fallback={MY_JOB_PRIMARY.map((v) => (
              <Link key={v.view ?? v.label} href={v.href ?? `/candidate/employee?view=${v.view}`} className={tabClass(false)}>
                <v.icon className="size-4" aria-hidden /> {v.label}
              </Link>
            ))}
          >
            <MyJobTabs />
          </Suspense>
        ) : (
          jobSearchDestinations(badges).map((n) => {
            const active = isDestActive(n, pathname, searchParams);
            if (n.disabled) {
              return (
                <span key={n.href} aria-disabled="true" title="Find work is coming soon" className={cn(tabClass(false), "cursor-not-allowed text-muted-foreground/45 hover:text-muted-foreground/45")}>
                  <n.icon className="size-4" aria-hidden /> {n.label}
                  <span className="text-[10px] font-medium">Coming soon</span>
                </span>
              );
            }
            return (
              <Link key={n.href} href={n.href} aria-current={active ? "page" : undefined} className={tabClass(active)}>
                <n.icon className="size-4" aria-hidden /> {n.label}
                <Badge count={n.badge} />
              </Link>
            );
          })
        )}
      </nav>
    </div>
  );
}

/**
 * Mobile bottom bar: five work destinations in My Job, four in Job Search.
 * Never mixes Find work with Schedule. Alerts stay in the header bell.
 * Rendered at layout root — NOT inside the header, whose backdrop-filter
 * would otherwise become the containing block and trap the fixed bar.
 */
export function CandidateBottomBar({ badges, stage = "seeking", betaMode = false, productPref = "hiring", teamsUnlocked = false }: { badges: CandidateBadges; stage?: CandidateStage; betaMode?: boolean; productPref?: ProductId; teamsUnlocked?: boolean }) {
  void stage;
  void betaMode;
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const liveProductPref = useCandidateProductPref(productPref);
  const section = sectionForPath(pathname, searchParams.toString(), teamsUnlocked ? liveProductPref : "hiring");
  const employment = searchParams.get("employment");
  const NAV = section === "myjob" ? myJobBottomDestinations(badges, employment) : jobSearchDestinations(badges);
  return (
    <nav aria-label="Candidate" className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
      <ul className="grid" style={{ gridTemplateColumns: `repeat(${NAV.length}, minmax(0, 1fr))` }}>
        {NAV.map((n) => {
          const active = isDestActive(n, pathname, searchParams);
          return (
            <li key={n.href}>
              {n.disabled ? (
                <span aria-disabled="true" title="Find work is coming soon" className="flex min-h-14 cursor-not-allowed flex-col items-center justify-center gap-0.5 px-1 text-[11px] font-medium text-muted-foreground/40">
                  <n.icon className="size-5" aria-hidden />
                  {n.label}
                  <span className="text-[9px] leading-none font-medium">Coming soon</span>
                </span>
              ) : (
              <Link
                href={n.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative flex min-h-14 flex-col items-center justify-center gap-0.5 px-1 text-[11px] font-medium",
                  active ? "text-primary" : "text-muted-foreground",
                )}
              >
                <n.icon className="size-5" aria-hidden />
                {n.label}
                {n.badge ? (
                  <span className="absolute top-1.5 right-1/4 rounded-full bg-warning-bg px-1 text-[10px] font-semibold text-warning-fg tabular-nums">
                    {n.badge}
                  </span>
                ) : null}
              </Link>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
