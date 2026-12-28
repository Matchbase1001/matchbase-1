"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useSyncExternalStore } from "react";
import {
  Building2,
  BriefcaseBusiness,
  CalendarDays,
  ChartColumn,
  ChevronsLeft,
  ChevronsRight,
  ClipboardCheck,
  ClipboardList,
  Clock,
  TrendingUp,
  CreditCard,
  BadgeCheck,
  LayoutDashboard,
  Lock,
  MessagesSquare,
  Settings,
  UsersRound,
  ShieldUser,
} from "lucide-react";
import { LogoMark } from "@/components/brand/logo";
import { ProductIdentity, SwitchProductControl } from "@/components/shell/product-switcher";
import { WorkspaceSwitcher } from "@/components/shell/workspace-switcher";
import { Tooltip } from "@/components/ui/primitives";
import type { ProductId } from "@/lib/products/types";
import { PRODUCT_LABELS, PRODUCT_PREF_KEY } from "@/lib/products/types";
import { isHiringPath, isTeamsManagePath, productForEmployerPath } from "@/lib/products/routing";
import { cn } from "@/lib/utils";

export type NavKey =
  | "dashboard"
  | "hiring-overview"
  | "jobs"
  | "candidates"
  | "talent-pool"
  | "messages"
  | "verify"
  | "notifications"
  | "interviews"
  | "analytics"
  | "team"
  | "billing"
  | "details"
  | "settings"
  | "roster"
  | "requests"
  | "employees"
  | "timesheets"
  | "time"
  | "payroll"
  | "teams-home"
  | "sales";

/**
 * Matchbase Hiring and Matchbase Teams are separate products with shared auth.
 * Messages stay product-scoped (hiring chats vs team chat). Notifications live
 * in the header bell — not duplicated as primary nav.
 */
export type Workspace = ProductId;
export type BadgeKey = NavKey | "teamMessages" | "hiringNotifications" | "workplaceNotifications";

interface NavItem {
  key: NavKey;
  label: string;
  icon: typeof LayoutDashboard;
  intelligence?: boolean;
  href?: string;
  exact?: boolean;
  activePrefixes?: string[];
  /** Paths under this item that belong to a more specific tab. */
  inactivePrefixes?: string[];
  badgeKey?: BadgeKey;
}

const ITEMS: Record<ProductId, NavItem[]> = {
  hiring: [
    { key: "dashboard", label: "Home", icon: LayoutDashboard, href: "/employer/dashboard" },
    { key: "jobs", label: "Jobs", icon: BriefcaseBusiness },
    { key: "candidates", label: "Applicants", icon: UsersRound, activePrefixes: ["/employer/talent-pool", "/employer/candidates"] },
    { key: "interviews", label: "Interviews", icon: CalendarDays },
    { key: "messages", label: "Messages", icon: MessagesSquare, href: "/employer/messages", exact: true },
    { key: "verify", label: "Verify", icon: BadgeCheck, href: "/employer/verification", activePrefixes: ["/employer/verification"] },
  ],
  teams: [
    { key: "teams-home", label: "Home", icon: LayoutDashboard, href: "/employer/teams" },
    { key: "employees", label: "Employees", icon: UsersRound },
    { key: "roster", label: "Schedule", icon: CalendarDays },
    { key: "timesheets", label: "Timesheets", icon: ClipboardCheck, href: "/employer/payroll/timesheets", activePrefixes: ["/employer/payroll/timesheets", "/employer/timesheets"] },
    { key: "time", label: "Time & attendance", icon: Clock, href: "/employer/time", activePrefixes: ["/employer/time"] },
    { key: "sales", label: "Sales & staffing", icon: TrendingUp, href: "/employer/sales" },
    { key: "payroll", label: "Payroll", icon: CreditCard, activePrefixes: ["/employer/payroll"], inactivePrefixes: ["/employer/payroll/timesheets"] },
    { key: "messages", label: "Messages", icon: MessagesSquare, href: "/employer/messages/team", badgeKey: "teamMessages" },
    { key: "requests", label: "Requests", icon: ClipboardList, href: "/employer/requests?tab=workplace" },
  ],
};

const SHARED: NavItem[] = [{ key: "analytics", label: "Analytics", icon: ChartColumn }];

const ADMIN: NavItem[] = [
  { key: "team", label: "Access & permissions", icon: ShieldUser },
  { key: "billing", label: "Billing", icon: CreditCard },
  { key: "details", label: "Details", icon: Building2, href: "/employer/details" },
  { key: "settings", label: "Settings", icon: Settings },
];

/** @deprecated Use productForEmployerPath — kept for call sites during migration. */
export function workspaceForPath(pathname: string, search = ""): ProductId | null {
  return productForEmployerPath(pathname, search);
}

function readStoredProduct(): ProductId | null {
  try {
    const v = window.localStorage.getItem(PRODUCT_PREF_KEY);
    return v === "hiring" || v === "teams" ? v : null;
  } catch {
    return null;
  }
}

function useProduct(pathname: string, search: string, available: readonly ProductId[]): ProductId {
  const fromRoute = productForEmployerPath(pathname, search);
  const stored = useSyncExternalStore(
    (onStoreChange) => {
      window.addEventListener("storage", onStoreChange);
      return () => window.removeEventListener("storage", onStoreChange);
    },
    readStoredProduct,
    () => null,
  );
  if (fromRoute && available.includes(fromRoute)) return fromRoute;
  if (stored && available.includes(stored)) return stored;
  return available[0] ?? "hiring";
}

const hrefFor = (it: NavItem) => it.href ?? `/employer/${it.key}`;
const isActive = (it: NavItem, pathname: string) => {
  if (it.inactivePrefixes?.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return false;
  if (it.activePrefixes?.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return true;
  const href = hrefFor(it).split("?")[0]!;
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

function NavList({
  items,
  hidden,
  locked,
  badges,
  collapsed,
  pathname,
}: {
  items: NavItem[];
  hidden: NavKey[];
  locked: NavKey[];
  badges: Partial<Record<BadgeKey, number>>;
  collapsed: boolean;
  pathname: string;
}) {
  return (
    <ul className="space-y-0.5">
      {items.map((it) => {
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
      })}
    </ul>
  );
}

export function EmployerSidebar({
  locked,
  hidden,
  orgName,
  planName,
  userId,
  badges = {},
  availableProducts = ["hiring", "teams"],
  workplaces = [],
  selectedWorkspaceId,
}: {
  locked: NavKey[];
  hidden: NavKey[];
  orgName: string;
  planName: string;
  userId: string;
  badges?: Partial<Record<BadgeKey, number>>;
  availableProducts?: readonly ProductId[];
  workplaces?: { id: string; label: string }[];
  selectedWorkspaceId?: string;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const collapsed = useSyncExternalStore(subscribe, getCollapsed, () => false);
  const available = availableProducts.length ? availableProducts : (["hiring"] as ProductId[]);
  const product = useProduct(pathname, searchParams.toString(), available);
  const teamsReady = workplaces.length > 0;
  const productItems = product === "teams" && !teamsReady ? [] : ITEMS[product];

  return (
    <aside
      className={cn(
        "sticky top-0 hidden h-screen shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-[width] duration-200 lg:flex",
        collapsed ? "w-16" : "w-60",
      )}
      aria-label={`${PRODUCT_LABELS[product]} navigation`}
    >
      <div className={cn("flex h-14 items-center gap-2.5 border-b border-sidebar-border px-3", collapsed && "justify-center px-0")}>
        <LogoMark className="size-7 shrink-0" />
        {!collapsed ? (
          <div className="min-w-0 flex-1">
            <ProductIdentity current={product} />
            <p className="truncate text-[11px] text-sidebar-muted">
              {orgName} · {planName}
            </p>
          </div>
        ) : (
          <ProductIdentity current={product} collapsed />
        )}
      </div>
      <nav className="flex-1 overflow-y-auto px-2.5 py-3">
        {product === "teams" ? <WorkspaceSwitcher workplaces={workplaces} selectedId={selectedWorkspaceId} collapsed={collapsed} /> : null}
        <NavList items={productItems} hidden={hidden} locked={locked} badges={badges} collapsed={collapsed} pathname={pathname} />
        <p className={cn("mt-6 mb-1.5 px-2.5 text-[11px] font-semibold tracking-wider text-sidebar-muted/80 uppercase", collapsed && "sr-only")}>Shared</p>
        <NavList items={SHARED} hidden={hidden} locked={locked} badges={badges} collapsed={collapsed} pathname={pathname} />
        <p className={cn("mt-6 mb-1.5 px-2.5 text-[11px] font-semibold tracking-wider text-sidebar-muted/80 uppercase", collapsed && "sr-only")}>Organisation</p>
        <NavList items={ADMIN} hidden={hidden} locked={locked} badges={badges} collapsed={collapsed} pathname={pathname} />
      </nav>
      <div className="space-y-1 border-t border-sidebar-border p-2.5">
        <SwitchProductControl current={product} available={available} userId={userId} collapsed={collapsed} />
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

export function EmployerMobileNav({
  hidden,
  userId,
  badges = {},
  availableProducts = ["hiring", "teams"],
  workplaces = [],
  selectedWorkspaceId,
}: {
  hidden: NavKey[];
  userId: string;
  badges?: Partial<Record<BadgeKey, number>>;
  availableProducts?: readonly ProductId[];
  workplaces?: { id: string; label: string }[];
  selectedWorkspaceId?: string;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const available = availableProducts.length ? availableProducts : (["hiring"] as ProductId[]);
  const product = useProduct(pathname, searchParams.toString(), available);
  const teamsReady = workplaces.length > 0;
  const productItems = product === "teams" && !teamsReady ? [] : ITEMS[product];
  return (
    <nav aria-label={`${PRODUCT_LABELS[product]} navigation`} className="min-w-0 border-b border-border bg-surface px-3 py-2 lg:hidden">
      <div className="mb-2 flex min-w-0 items-center justify-between gap-2">
        <ProductIdentity current={product} tone="surface" />
        <SwitchProductControl current={product} available={available} userId={userId} tone="surface" />
      </div>
      {product === "teams" ? (
        <div className="mb-2">
          <WorkspaceSwitcher workplaces={workplaces} selectedId={selectedWorkspaceId} />
        </div>
      ) : null}
      <div className="flex min-w-0 gap-1 overflow-x-auto">
        {[...productItems, ...SHARED, ...ADMIN]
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

/** Guard helpers for deep links that still use the old workspace names. */
export function pathImpliesHiring(pathname: string, search = "") {
  return isHiringPath(pathname, search);
}
export function pathImpliesTeams(pathname: string, search = "") {
  return isTeamsManagePath(pathname, search);
}
