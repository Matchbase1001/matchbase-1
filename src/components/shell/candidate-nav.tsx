"use client";

import Link from "next/link";
import { Suspense, useSyncExternalStore } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import {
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
import { Tooltip } from "@/components/ui/primitives";
import { ME_VIEWS } from "@/components/shell/section-subnav";
import { cn } from "@/lib/utils";

/**
 * Two primary sections, divided exactly like the employer's Hiring |
 * Workplace sidebar: a segmented switch sits at the left of the tab row and
 * the destinations under it change with the section.
 *  - Job Search: Today · Find work · Messages · Me
 *  - My Job (work-first): Home · Schedule · Pay · Messages · More
 * Job Search is an optional workspace switch when employed — not a sixth
 * peer of Schedule on the My Job bottom bar. Alerts live in the header bell.
 */
export type CandidateStage = "seeking" | "getting_started" | "working";
export type CandidateSection = "jobsearch" | "myjob";

export const sectionForPath = (pathname: string, search = ""): CandidateSection => {
  const params = new URLSearchParams(search.replace(/^\?/, ""));
  if (pathname.startsWith("/candidate/employee")) return "myjob";
  if (pathname.startsWith("/candidate/notifications") && params.get("section") === "my_job") return "myjob";
  if (pathname.startsWith("/candidate/messages") && params.get("view") === "team") return "myjob";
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
}

function jobSearchDestinations(badges: { messages: number; invitations: number }): Dest[] {
  return [
    { href: "/candidate/dashboard", label: "Today", icon: House, prefixes: ["/candidate/dashboard"] },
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
      prefixes: ["/candidate/profile", "/candidate/availability", "/candidate/preferences", "/candidate/privacy", "/candidate/settings"],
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
};

function myJobBottomDestinations(badges: CandidateBadges): Dest[] {
  return [
    { href: "/candidate/employee?view=overview", label: "Home", icon: House, view: "overview" },
    { href: "/candidate/employee?view=schedule", label: "Schedule", icon: CalendarDays, view: "schedule" },
    { href: "/candidate/employee?view=pay", label: "Pay", icon: Banknote, view: "pay" },
    {
      href: "/candidate/messages?view=team",
      label: "Messages",
      icon: MessagesSquare,
      prefixes: ["/candidate/messages"],
      messageView: "team",
      badge: badges.messages,
    },
    { href: "/candidate/employee?view=more", label: "More", icon: Ellipsis, view: "more" },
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
 * Job Search | My Job — same format as the employer's workspace switch:
 * a segmented control dividing the section, placed at the left of the tabs.
 */
export function CandidateSectionSwitch({ section }: { section: CandidateSection }) {
  const item = (active: boolean) =>
    cn(
      "flex-1 rounded-md px-3 py-1.5 text-[13px] font-medium whitespace-nowrap transition-colors",
      active ? "bg-surface text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
    );
  return (
    <div role="group" aria-label="Candidate sections" className="flex shrink-0 gap-1 self-center rounded-lg bg-muted p-1">
      <Link href="/candidate/dashboard" aria-current={section === "jobsearch" ? "page" : undefined} className={item(section === "jobsearch")}>
        Job Search
      </Link>
      <Link href="/candidate/employee?view=overview" aria-current={section === "myjob" ? "page" : undefined} className={item(section === "myjob")}>
        My Job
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
  const onTeamMessages = pathname.startsWith("/candidate/messages") && params.get("view") === "team";
  return (
    <>
      {MY_JOB_PRIMARY.map((item) => {
        if (item.href) {
          return (
            <Link key={item.label} href={item.href} aria-current={onTeamMessages ? "page" : undefined} className={tabClass(onTeamMessages)}>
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
  "/candidate/availability": CalendarClock,
  "/candidate/preferences": SlidersHorizontal,
  "/candidate/privacy": ShieldCheck,
  "/candidate/settings": Settings,
};

/**
 * Desktop left sidebar mirroring the employer's: brand block on top, the
 * Job Search | My Job switch under it (same format as Hiring | Workplace),
 * then the active section's items, then the Me group. Collapsible like the
 * employer's. Below lg the header tab row + mobile bottom bar take over.
 */
export function CandidateSidebar({ name, subtitle, badges }: { name: string; subtitle: string; badges: CandidateBadges }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const collapsed = useSyncExternalStore(subscribeSidebar, getSidebarCollapsed, () => false);
  const section = sectionForPath(pathname, searchParams.toString());
  const meActiveHref = ME_VIEWS.filter((i) => pathname === i.href || pathname.startsWith(`${i.href}/`)).sort((a, b) => b.href.length - a.href.length)[0]?.href;

  const itemClass = (active: boolean) =>
    cn(
      "group flex h-9 items-center gap-3 rounded-md px-2.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-white/60",
      active ? "bg-sidebar-accent text-white" : "text-sidebar-muted hover:bg-sidebar-accent/60 hover:text-white",
      collapsed && "justify-center px-0",
    );

  const renderItem = (key: string, href: string, label: string, Icon: typeof House, active: boolean, count?: number) => {
    const link = (
      <Link href={href} aria-current={active ? "page" : undefined} className={itemClass(active)}>
        <span className="relative shrink-0">
          <Icon className="size-[18px]" aria-hidden />
          {collapsed && count ? (
            <span className="absolute -top-1.5 -right-1.5 flex size-4 items-center justify-center rounded-full bg-warning-bg text-[9px] font-semibold text-warning-fg tabular-nums">
              {count > 9 ? "9+" : count}
            </span>
          ) : null}
        </span>
        {collapsed ? <span className="sr-only">{label}</span> : <span className="flex-1 truncate">{label}</span>}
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

  const switchItem = (active: boolean) =>
    cn("flex-1 rounded-md px-2 py-1.5 text-[13px] font-medium transition-colors", active ? "bg-sidebar text-white shadow-sm" : "text-sidebar-muted hover:text-white");

  return (
    <aside
      className={cn(
        "sticky top-0 hidden h-screen shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-[width] duration-200 lg:flex",
        collapsed ? "w-16" : "w-60",
      )}
      aria-label="Candidate navigation"
    >
      <div className={cn("flex h-14 items-center gap-2.5 border-b border-sidebar-border px-4", collapsed && "justify-center px-0")}>
        <LogoMark className="size-7" />
        {!collapsed ? (
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-white">{name}</p>
            <p className="text-[11px] text-sidebar-muted">{subtitle}</p>
          </div>
        ) : null}
      </div>
      <div className="px-2.5 pt-3">
        <div role="group" aria-label="Candidate sections" className={cn("flex gap-1 rounded-lg bg-sidebar-accent/50 p-1", collapsed && "flex-col")}>
          <Link href="/candidate/dashboard" aria-current={section === "jobsearch" ? "page" : undefined} className={switchItem(section === "jobsearch")}>
            {collapsed ? "JS" : "Job Search"}
          </Link>
          <Link href="/candidate/employee?view=overview" aria-current={section === "myjob" ? "page" : undefined} className={switchItem(section === "myjob")}>
            {collapsed ? "MJ" : "My Job"}
          </Link>
        </div>
      </div>
      <nav className="flex-1 overflow-y-auto px-2.5 py-3" aria-label={section === "myjob" ? "My Job" : "Job Search"}>
        {section === "myjob" ? (
          <Suspense
            fallback={
              <ul className="space-y-0.5">
                {MY_JOB_PRIMARY.map((v) =>
                  renderItem(v.view ?? v.label, v.href ?? `/candidate/employee?view=${v.view}`, v.label, v.icon, false),
                )}
              </ul>
            }
          >
            <CandidateSidebarMyJobItems collapsed={collapsed} renderItem={renderItem} messagesBadge={badges.messages} />
          </Suspense>
        ) : (
          <ul className="space-y-0.5">
            {jobSearchDestinations(badges).map((d) =>
              renderItem(d.href, d.href, d.label, d.icon, isDestActive(d, pathname, searchParams), d.badge),
            )}
          </ul>
        )}
        <p className={cn("mt-6 mb-1.5 px-2.5 text-[11px] font-semibold tracking-wider text-sidebar-muted/80 uppercase", collapsed && "sr-only")}>Me</p>
        <ul className="space-y-0.5">
          {ME_VIEWS.map((i) => renderItem(i.href, i.href, i.label, ME_ICONS[i.href] ?? CircleUserRound, meActiveHref === i.href))}
        </ul>
      </nav>
      <div className="border-t border-sidebar-border p-2.5">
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
}: {
  collapsed: boolean;
  renderItem: (key: string, href: string, label: string, Icon: typeof House, active: boolean, count?: number) => React.ReactNode;
  messagesBadge?: number;
}) {
  void collapsed;
  const pathname = usePathname();
  const params = useSearchParams();
  const view = params.get("view") ?? "overview";
  const employment = params.get("employment");
  const q = (v: string) => `/candidate/employee?${employment ? `employment=${employment}&` : ""}view=${v}`;
  const onTeamMessages = pathname.startsWith("/candidate/messages") && params.get("view") === "team";
  return (
    <ul className="space-y-0.5">
      {MY_JOB_PRIMARY.map((item) => {
        if (item.href) {
          return renderItem(item.label, item.href, item.label, item.icon, onTeamMessages, messagesBadge);
        }
        // Desktop lists secondary tools separately — only highlight exact More when on ?view=more.
        return renderItem(item.view!, q(item.view!), item.label, item.icon, !onTeamMessages && view === item.view);
      })}
      <li className="my-2 border-t border-sidebar-border/60" aria-hidden />
      {MY_JOB_SECONDARY.map((item) => renderItem(item.view, q(item.view), item.label, item.icon, !onTeamMessages && view === item.view))}
    </ul>
  );
}

export function CandidateNav({ badges, stage = "seeking" }: { badges: CandidateBadges; stage?: CandidateStage }) {
  void stage;
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const section = sectionForPath(pathname, searchParams.toString());
  return (
    <div className="-mb-px hidden items-stretch gap-2 md:flex lg:hidden">
      <CandidateSectionSwitch section={section} />
      <nav aria-label={section === "myjob" ? "My Job" : "Job Search"} className="flex gap-1 overflow-x-auto">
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
export function CandidateBottomBar({ badges, stage = "seeking" }: { badges: CandidateBadges; stage?: CandidateStage }) {
  void stage;
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const section = sectionForPath(pathname, searchParams.toString());
  const NAV = section === "myjob" ? myJobBottomDestinations(badges) : jobSearchDestinations(badges);
  return (
    <nav aria-label="Candidate" className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
      <ul className="grid" style={{ gridTemplateColumns: `repeat(${NAV.length}, minmax(0, 1fr))` }}>
        {NAV.map((n) => {
          const active = isDestActive(n, pathname, searchParams);
          return (
            <li key={n.href}>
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
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
