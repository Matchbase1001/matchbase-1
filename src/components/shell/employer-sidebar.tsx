"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useSyncExternalStore } from "react";
import {
  Bell,
  BriefcaseBusiness,
  CalendarDays,
  ChartColumn,
  ChevronsLeft,
  ChevronsRight,
  ClipboardList,
  CreditCard,
  LayoutDashboard,
  Lock,
  MessagesSquare,
  Settings,
  UsersRound,
  ShieldUser,
} from "lucide-react";
import { LogoMark } from "@/components/brand/logo";
import { Tooltip } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

export type NavKey =
  | "dashboard"
  | "hiring-overview"
  | "jobs"
  | "candidates"
  | "talent-pool"
  | "messages"
  | "notifications"
  | "interviews"
  | "analytics"
  | "team"
  | "billing"
  | "settings"
  | "roster"
  | "requests"
  | "employees"
  | "timesheets"
  | "payroll";

/**
 * Two workspaces in one account: Hiring (find and hire people) and Workplace
 * (run the team day to day). Messages is split by workspace: hiring chats with
 * candidates live under Hiring, team chat lives under Workplace. Notifications
 * are also split (Hiring vs Workplace inboxes) and stay separate from Messages.
 * Analytics and organisation settings are shared.
 */
export type Workspace = "hiring" | "workplace";
export type BadgeKey = NavKey | "teamMessages" | "hiringNotifications" | "workplaceNotifications";
interface NavItem {
  key: NavKey;
  label: string;
  icon: typeof LayoutDashboard;
  intelligence?: boolean;
  /** Defaults to `/employer/<key>`. */
  href?: string;
  /** Active state must match exactly (used where one href prefixes another). */
  exact?: boolean;
  /** Extra path prefixes that also mark this item active (grouped sub-areas). */
  activePrefixes?: string[];
  badgeKey?: BadgeKey;
}
const ITEMS: Record<Workspace, NavItem[]> = {
  hiring: [
    { key: "dashboard", label: "Today", icon: LayoutDashboard, href: "/employer/dashboard" },
    { key: "jobs", label: "Jobs", icon: BriefcaseBusiness },
    { key: "candidates", label: "Talent", icon: UsersRound, activePrefixes: ["/employer/talent-pool"] },
    { key: "interviews", label: "Interviews", icon: CalendarDays },
    { key: "messages", label: "Messages", icon: MessagesSquare, href: "/employer/messages", exact: true },
    {
      key: "notifications",
      label: "Notifications",
      icon: Bell,
      href: "/employer/notifications?section=hiring",
      activePrefixes: ["/employer/notifications"],
      badgeKey: "hiringNotifications",
    },
  ],
  workplace: [
    { key: "roster", label: "Schedule", icon: CalendarDays },
    { key: "requests", label: "Requests", icon: ClipboardList, href: "/employer/requests?tab=workplace" },
    { key: "employees", label: "My Team", icon: UsersRound },
    { key: "payroll", label: "Payroll", icon: CreditCard, activePrefixes: ["/employer/payroll", "/employer/timesheets"] },
    { key: "messages", label: "Messages", icon: MessagesSquare, href: "/employer/messages/team", badgeKey: "teamMessages" },
    {
      key: "notifications",
      label: "Notifications",
      icon: Bell,
      href: "/employer/notifications?section=workplace",
      activePrefixes: ["/employer/notifications"],
      badgeKey: "workplaceNotifications",
    },
  ],
};
const SHARED: NavItem[] = [
  { key: "analytics", label: "Analytics", icon: ChartColumn },
];
const WORKSPACE_HOME: Record<Workspace, string> = { hiring: "/employer/dashboard", workplace: "/employer/roster" };

export function workspaceForPath(pathname: string, search = ""): Workspace | null {
  if (pathname.startsWith("/employer/messages/team")) return "workplace";
  if (pathname.startsWith("/employer/notifications")) {
    return new URLSearchParams(search.replace(/^\?/, "")).get("section") === "workplace" ? "workplace" : "hiring";
  }
  if (pathname.startsWith("/employer/requests")) {
    return new URLSearchParams(search.replace(/^\?/, "")).get("tab") === "hiring" ? "hiring" : "workplace";
  }
  if (/^\/(employer)\/(hiring|dashboard|jobs|candidates|talent-pool|interviews|messages)(\/|$)/.test(pathname)) return "hiring";
  if (/^\/(employer)\/(roster|employees|timesheets|payroll)(\/|$)/.test(pathname)) return "workplace";
  return null;
}

const WS_KEY = "mf-workspace";

function readStoredWorkspace(): Workspace | null {
  try {
    const v = window.localStorage.getItem(WS_KEY);
    return v === "hiring" || v === "workplace" ? v : null;
  } catch {
    return null;
  }
}

function useWorkspace(pathname: string, search = ""): [Workspace, (w: Workspace) => void] {
  const fromRoute = workspaceForPath(pathname, search);
  // Never read localStorage during SSR render — useSyncExternalStore keeps
  // server/client markup aligned, then applies the stored preference after hydrate.
  const stored = useSyncExternalStore(
    (onStoreChange) => {
      window.addEventListener("storage", onStoreChange);
      return () => window.removeEventListener("storage", onStoreChange);
    },
    readStoredWorkspace,
    () => null,
  );
  const active: Workspace = fromRoute ?? stored ?? "workplace";
  const choose = (w: Workspace) => {
    window.localStorage.setItem(WS_KEY, w);
    window.location.href = WORKSPACE_HOME[w];
  };
  return [active, choose];
}

function WorkspaceSwitch({ active, choose, collapsed }: { active: Workspace; choose: (w: Workspace) => void; collapsed?: boolean }) {
  return (
    <div className={cn("flex gap-1 rounded-lg bg-sidebar-accent/50 p-1", collapsed && "flex-col")} role="group" aria-label="Workspace">
      {(["hiring", "workplace"] as Workspace[]).map((w) => (
        <button
          key={w}
          type="button"
          onClick={() => choose(w)}
          aria-pressed={active === w}
          className={cn("flex-1 rounded-md px-2 py-1.5 text-[13px] font-medium transition-colors", active === w ? "bg-sidebar text-white shadow-sm" : "text-sidebar-muted hover:text-white")}
        >
          {collapsed ? w[0]!.toUpperCase() : w === "hiring" ? "Hiring" : "Workplace"}
        </button>
      ))}
    </div>
  );
}
const ADMIN: NavItem[] = [
  { key: "team", label: "Access & permissions", icon: ShieldUser },
  { key: "billing", label: "Billing", icon: CreditCard },
  { key: "settings", label: "Settings", icon: Settings },
];

const hrefFor = (it: NavItem) => it.href ?? `/employer/${it.key}`;
const isActive = (it: NavItem, pathname: string) => {
  if (it.activePrefixes?.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return true;
  const href = hrefFor(it);
  return it.exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
};

const KEY = "mf-sidebar-collapsed";
const listeners = new Set<() => void>();
function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}
function getCollapsed() {
  return typeof window !== "undefined" && window.localStorage.getItem(KEY) === "1";
}
function setCollapsed(v: boolean) {
  window.localStorage.setItem(KEY, v ? "1" : "0");
  listeners.forEach((l) => l());
}

export function EmployerSidebar({
  locked,
  hidden,
  orgName,
  planName,
  badges = {},
}: {
  locked: NavKey[];
  hidden: NavKey[];
  orgName: string;
  planName: string;
  badges?: Partial<Record<BadgeKey, number>>;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const collapsed = useSyncExternalStore(subscribe, getCollapsed, () => false);
  const [workspace, chooseWorkspace] = useWorkspace(pathname, searchParams.toString());

  const item = (it: NavItem) => {
    if (hidden.includes(it.key)) return null;
    const href = hrefFor(it);
    const active = isActive(it, pathname);
    const isLocked = locked.includes(it.key);
    const count = badges[it.badgeKey ?? it.key] ?? 0;
    const link = (
      <Link
        href={href}
        aria-current={active ? "page" : undefined}
        className={cn(
          "group flex h-9 items-center gap-3 rounded-md px-2.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-white/60",
          active ? "bg-sidebar-accent text-white" : "text-sidebar-muted hover:bg-sidebar-accent/60 hover:text-white",
          collapsed && "justify-center px-0",
        )}
      >
        <span className="relative shrink-0">
          <it.icon className={cn("size-[18px]", active && (it.intelligence ? "text-intelligence" : "text-white"), !active && it.intelligence && "text-intelligence/80")} aria-hidden />
          {collapsed && count ? (
            <span className="absolute -top-1.5 -right-1.5 flex size-4 items-center justify-center rounded-full bg-warning-bg text-[9px] font-semibold text-warning-fg tabular-nums">
              {count > 9 ? "9+" : count}
            </span>
          ) : null}
        </span>
        {collapsed ? <span className="sr-only">{it.label}</span> : <span className="flex-1 truncate">{it.label}</span>}
        {!collapsed && count ? (
          <span className="rounded-full bg-warning-bg px-1.5 text-[11px] font-semibold text-warning-fg tabular-nums">
            {count}
            <span className="sr-only"> unread</span>
          </span>
        ) : null}
        {!collapsed && isLocked ? <Lock className="size-3.5 text-sidebar-muted" aria-label="Upgrade required" /> : null}
      </Link>
    );
    return (
      <li key={it.key}>
        {collapsed ? (
          <Tooltip content={it.label} side="right">
            {link}
          </Tooltip>
        ) : (
          link
        )}
      </li>
    );
  };

  return (
    <aside
      className={cn(
        "sticky top-0 hidden h-screen shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-[width] duration-200 lg:flex",
        collapsed ? "w-16" : "w-60",
      )}
      aria-label="Employer navigation"
    >
      <div className={cn("flex h-14 items-center gap-2.5 border-b border-sidebar-border px-4", collapsed && "justify-center px-0")}>
        <LogoMark className="size-7" />
        {!collapsed ? (
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-white">{orgName}</p>
            <p className="text-[11px] text-sidebar-muted">{planName} plan</p>
          </div>
        ) : null}
      </div>
      <div className="px-2.5 pt-3">
        <WorkspaceSwitch active={workspace} choose={chooseWorkspace} collapsed={collapsed} />
      </div>
      <nav className="flex-1 overflow-y-auto px-2.5 py-3">
        <ul className="space-y-0.5">{ITEMS[workspace].map(item)}</ul>
        <p className={cn("mt-6 mb-1.5 px-2.5 text-[11px] font-semibold tracking-wider text-sidebar-muted/80 uppercase", collapsed && "sr-only")}>Shared</p>
        <ul className="space-y-0.5">{SHARED.map(item)}</ul>
        <p className={cn("mt-6 mb-1.5 px-2.5 text-[11px] font-semibold tracking-wider text-sidebar-muted/80 uppercase", collapsed && "sr-only")}>Organisation</p>
        <ul className="space-y-0.5">{ADMIN.map(item)}</ul>
      </nav>
      <div className="border-t border-sidebar-border p-2.5">
        <button
          type="button"
          onClick={() => setCollapsed(!collapsed)}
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

export function EmployerMobileNav({ hidden, badges = {} }: { hidden: NavKey[]; badges?: Partial<Record<BadgeKey, number>> }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [workspace, chooseWorkspace] = useWorkspace(pathname, searchParams.toString());
  return (
    <nav aria-label="Employer navigation" className="border-b border-border bg-surface px-3 py-2 lg:hidden">
      <WorkspaceSwitch active={workspace} choose={chooseWorkspace} />
      <div className="mt-2 flex gap-1 overflow-x-auto">
      {[...ITEMS[workspace], ...SHARED, ...ADMIN]
        .filter((i) => !hidden.includes(i.key))
        .map((i) => {
          const href = hrefFor(i);
          const active = isActive(i, pathname);
          const count = badges[i.badgeKey ?? i.key] ?? 0;
          return (
            <Link
              key={i.key}
              href={href}
              aria-current={active ? "page" : undefined}
              className={cn("flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[13px] font-medium", active ? "bg-primary-soft text-primary" : "text-muted-foreground")}
            >
              <i.icon className="size-4" aria-hidden /> {i.label}
              {count ? (
                <span className="rounded-full bg-warning-bg px-1.5 text-[11px] font-semibold text-warning-fg tabular-nums">
                  {count}
                  <span className="sr-only"> unread</span>
                </span>
              ) : null}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
