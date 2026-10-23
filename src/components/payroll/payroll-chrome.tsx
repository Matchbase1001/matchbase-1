"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDown, Search, Settings } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/overlay";
import { cn } from "@/lib/utils";

type PayrollMenuItem = { href: string; label: string; exact?: boolean; icon?: boolean };
type PayrollMenuGroup = { heading?: string; dividerBefore?: boolean; items: PayrollMenuItem[] };

/** Exact Xero Payroll menu groups. */
export const PAYROLL_MENU: PayrollMenuGroup[] = [
  { items: [{ href: "/employer/payroll", label: "Payroll overview", exact: true }] },
  {
    heading: "Employee management",
    items: [
      { href: "/employer/payroll/employees", label: "Employees" },
      { href: "/employer/payroll/leave", label: "Leave" },
      { href: "/employer/payroll/timesheets", label: "Timesheets" },
    ],
  },
  {
    heading: "Payroll processing",
    items: [
      { href: "/employer/payroll/pay-runs", label: "Pay employees" },
      { href: "/employer/payroll/super", label: "Superannuation" },
      { href: "/employer/payroll/stp", label: "Single Touch Payroll" },
    ],
  },
  {
    heading: "Administration",
    items: [{ href: "/employer/payroll/history", label: "Payroll history" }],
  },
  {
    dividerBefore: true,
    items: [{ href: "/employer/payroll/settings", label: "Payroll settings", icon: true }],
  },
];

function pathActive(pathname: string, href: string, exact?: boolean) {
  if (exact) return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function payrollSectionTitle(pathname: string): string {
  const flat = PAYROLL_MENU.flatMap((g) => g.items);
  const hit = flat
    .filter((i) => pathActive(pathname, i.href, i.exact))
    .sort((a, b) => b.href.length - a.href.length)[0];
  return hit?.label ?? "Payroll";
}

/** Xero-style Payroll ▾ mega-menu (white panel, section headings, settings + gear). */
export function PayrollMenuDropdown() {
  const pathname = usePathname();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-sm font-semibold text-[#1b2e4b] hover:bg-black/5 focus-visible:outline-2 focus-visible:outline-primary/40 dark:text-foreground dark:hover:bg-white/10"
        >
          Payroll
          <ChevronDown className="size-4 opacity-70" aria-hidden />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-[280px] p-0 shadow-xl">
        {PAYROLL_MENU.map((group, gi) => (
          <div key={gi} className={cn("py-1", group.dividerBefore && "border-t border-border")}>
            {group.heading ? (
              <p className="px-4 pt-2.5 pb-1 text-[11px] font-normal text-[#6b7785] dark:text-muted-foreground">{group.heading}</p>
            ) : null}
            <ul>
              {group.items.map((item) => {
                const active = pathActive(pathname, item.href, item.exact);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      className={cn(
                        "flex items-center justify-between px-4 py-2 text-[15px] text-[#172b4d] hover:bg-[#f4f5f7] dark:text-foreground dark:hover:bg-neutral-bg",
                        active && "bg-[#deebff] font-medium text-[#0052cc] dark:bg-primary-soft dark:text-primary",
                      )}
                    >
                      {item.label}
                      {item.icon ? <Settings className="size-4 text-[#6b7785]" aria-hidden /> : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * Xero page chrome: light grey header strip with title (+ optional status tabs)
 * and primary actions on the right.
 */
export function XeroPageHeader({
  title,
  tabs,
  actions,
}: {
  title: string;
  tabs?: { href: string; label: string; active?: boolean }[];
  actions?: React.ReactNode;
}) {
  return (
    <div className="-mx-4 mb-5 border-b border-[#dfe1e6] bg-[#f4f5f7] px-4 py-4 sm:-mx-6 sm:px-6 dark:border-border dark:bg-surface-subtle">
      <div className="mb-3">
        <PayrollMenuDropdown />
      </div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-end gap-6">
          <h1 className="text-[22px] leading-tight font-semibold text-[#172b4d] dark:text-foreground">{title}</h1>
          {tabs?.length ? (
            <nav aria-label={`${title} views`} className="flex gap-4">
              {tabs.map((t) => (
                <Link
                  key={t.href}
                  href={t.href}
                  aria-current={t.active ? "page" : undefined}
                  className={cn(
                    "-mb-px border-b-[3px] pb-2 text-[15px] font-medium",
                    t.active
                      ? "border-[#0052cc] text-[#0052cc] dark:border-primary dark:text-primary"
                      : "border-transparent text-[#6b7785] hover:text-[#172b4d] dark:text-muted-foreground dark:hover:text-foreground",
                  )}
                >
                  {t.label}
                </Link>
              ))}
            </nav>
          ) : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
    </div>
  );
}

/** White Xero content panel. */
export function XeroPanel({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("overflow-hidden rounded-lg border border-[#dfe1e6] bg-white shadow-sm dark:border-border dark:bg-surface", className)}>
      {children}
    </div>
  );
}

/** Search field matching Xero employees toolbar. */
export function XeroSearch({ name = "q", defaultValue, action, hidden }: { name?: string; defaultValue?: string; action: string; hidden?: Record<string, string> }) {
  return (
    <form action={action} method="get" className="relative min-w-0 flex-1">
      {hidden
        ? Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)
        : null}
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[#6b7785]" aria-hidden />
      <input
        name={name}
        defaultValue={defaultValue}
        placeholder="Search"
        aria-label="Search"
        className="h-10 w-full rounded-md border border-[#dfe1e6] bg-[#fafbfc] pr-3 pl-9 text-[15px] text-[#172b4d] placeholder:text-[#6b7785] focus-visible:border-[#4c9aff] focus-visible:bg-white focus-visible:outline-none dark:border-border dark:bg-surface-subtle dark:text-foreground"
      />
    </form>
  );
}

export function XeroGhostButton({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="inline-flex h-10 shrink-0 items-center rounded-md border border-[#dfe1e6] bg-white px-3.5 text-[14px] font-medium text-[#172b4d] hover:bg-[#f4f5f7] dark:border-border dark:bg-surface dark:text-foreground dark:hover:bg-neutral-bg"
    >
      {children}
    </Link>
  );
}

export function XeroPrimaryButton({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="inline-flex h-10 shrink-0 items-center rounded-md bg-[#0052cc] px-3.5 text-[14px] font-medium text-white hover:bg-[#0747a6] dark:bg-primary dark:hover:bg-primary-hover"
    >
      {children}
    </Link>
  );
}

export function XeroStatusPill({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex rounded-full bg-[#dfe1e6] px-2.5 py-0.5 text-xs font-medium text-[#42526e] dark:bg-neutral-bg dark:text-neutral-fg">
      {children}
    </span>
  );
}

export function XeroFilterPill({ href, active, children }: { href: string; active?: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "inline-flex h-8 items-center rounded-md border px-3 text-[13px] font-medium",
        active
          ? "border-[#0052cc] bg-white text-[#0052cc] dark:border-primary dark:text-primary"
          : "border-[#dfe1e6] bg-white text-[#42526e] hover:bg-[#f4f5f7] dark:border-border dark:bg-surface dark:text-muted-foreground",
      )}
    >
      {children}
    </Link>
  );
}
