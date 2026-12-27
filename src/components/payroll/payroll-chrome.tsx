"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDown, Search, Settings } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/overlay";
import { cn } from "@/lib/utils";

type PayrollMenuItem = { href: string; label: string; exact?: boolean; icon?: boolean };
type PayrollMenuGroup = { heading?: string; dividerBefore?: boolean; items: PayrollMenuItem[] };

/** Payroll menu groups for the Workplace Payroll dropdown. */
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

/** Matchbase Payroll ▾ mega-menu. */
export function PayrollMenuDropdown() {
  const pathname = usePathname();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-sm font-semibold text-primary hover:bg-primary-soft focus-visible:outline-2 focus-visible:outline-primary/40"
        >
          Payroll
          <ChevronDown className="size-4 opacity-70" aria-hidden />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-[280px] overflow-hidden rounded-xl border-border p-0 shadow-xl">
        {PAYROLL_MENU.map((group, gi) => (
          <div key={gi} className={cn("py-1", group.dividerBefore && "border-t border-border")}>
            {group.heading ? (
              <p className="px-4 pt-2.5 pb-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">{group.heading}</p>
            ) : null}
            <ul>
              {group.items.map((item) => {
                const active = pathActive(pathname, item.href, item.exact);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      className={cn(
                        "flex items-center justify-between px-4 py-2 text-[15px] text-foreground hover:bg-surface-subtle",
                        active && "bg-primary-soft font-medium text-primary",
                      )}
                    >
                      {item.label}
                      {item.icon ? <Settings className="size-4 text-muted-foreground" aria-hidden /> : null}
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
 * Payroll page chrome aligned with Matchbase Workplace language
 * (eyebrow menu, display title, optional view tabs).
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
    <header className="relative mb-8 flex flex-col gap-4">
      <div>
        <PayrollMenuDropdown />
      </div>
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end sm:gap-6">
          <h1 className="text-3xl font-semibold tracking-tight text-navy sm:text-4xl">{title}</h1>
          {tabs?.length ? (
            <nav aria-label={`${title} views`} className="flex gap-1 overflow-x-auto rounded-xl border border-border/70 bg-surface/60 px-1.5 pt-1.5 backdrop-blur-sm">
              {tabs.map((t) => (
                <Link
                  key={t.href}
                  href={t.href}
                  aria-current={t.active ? "page" : undefined}
                  className={cn(
                    "-mb-px rounded-lg border-b-2 px-3 py-2.5 text-sm font-medium whitespace-nowrap transition-colors",
                    t.active
                      ? "border-primary bg-primary-soft/60 text-foreground"
                      : "border-transparent text-muted-foreground hover:bg-surface-subtle hover:text-foreground",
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
    </header>
  );
}

/** Content panel matching Workplace surface sections. */
export function XeroPanel({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("overflow-hidden rounded-3xl border border-card-border bg-surface shadow-card shadow-xs backdrop-blur-sm", className)}>
      {children}
    </div>
  );
}

/** Search field for payroll toolbars. */
export function XeroSearch({ name = "q", defaultValue, action, hidden }: { name?: string; defaultValue?: string; action: string; hidden?: Record<string, string> }) {
  return (
    <form action={action} method="get" className="relative min-w-0 flex-1">
      {hidden
        ? Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)
        : null}
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
      <input
        name={name}
        defaultValue={defaultValue}
        placeholder="Search"
        aria-label="Search"
        className="h-10 w-full rounded-xl border border-border bg-surface-subtle/80 pr-3 pl-9 text-[15px] text-foreground placeholder:text-muted-foreground focus-visible:border-primary focus-visible:bg-surface focus-visible:outline-none"
      />
    </form>
  );
}

export function XeroGhostButton({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="inline-flex h-10 shrink-0 items-center rounded-xl border border-border bg-surface px-3.5 text-[14px] font-medium text-foreground transition-colors hover:bg-surface-subtle"
    >
      {children}
    </Link>
  );
}

export function XeroPrimaryButton({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="inline-flex h-10 shrink-0 items-center rounded-xl bg-primary px-3.5 text-[14px] font-medium text-primary-foreground transition-colors hover:bg-primary-hover"
    >
      {children}
    </Link>
  );
}

const STATUS_TONE = {
  neutral: "bg-[#f4f5f7] text-[#5e6c84] dark:bg-neutral-bg dark:text-neutral-fg",
  approved: "bg-[#e3fcef] text-[#006644] dark:bg-emerald-950 dark:text-emerald-200",
  pending: "bg-[#fffae6] text-[#974f0c] dark:bg-amber-950 dark:text-amber-200",
  declined: "bg-[#ffebe6] text-[#bf2600] dark:bg-red-950 dark:text-red-200",
} as const;

export function XeroStatusPill({
  children,
  tone = "neutral",
}: {
  children: React.ReactNode;
  tone?: keyof typeof STATUS_TONE;
}) {
  return (
    <span className={cn("inline-flex rounded-md px-2.5 py-0.5 text-xs font-medium", STATUS_TONE[tone])}>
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
        "inline-flex h-8 items-center rounded-lg border px-3 text-[13px] font-medium transition-colors",
        active
          ? "border-primary bg-primary-soft text-primary"
          : "border-border bg-surface text-muted-foreground hover:bg-surface-subtle hover:text-foreground",
      )}
    >
      {children}
    </Link>
  );
}
