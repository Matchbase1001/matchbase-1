"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

/** The candidate's Me section: profile editing and account tools. */
export const ME_VIEWS = [
  { href: "/candidate/profile", label: "Profile" },
  { href: "/candidate/verify", label: "Verify" },
  { href: "/candidate/availability", label: "Availability" },
  { href: "/candidate/preferences", label: "Preferences" },
  { href: "/candidate/privacy", label: "Privacy" },
  { href: "/candidate/settings", label: "Settings" },
];

/** Contextual secondary navigation inside a primary destination (e.g. Talent → Applicants | Talent pool, Schedule → Roster | Timesheets). */
export function SectionSubnav({ items, label, className }: { items: { href: string; label: string; badge?: number }[]; label: string; className?: string }) {
  const pathname = usePathname();
  // Longest matching href wins, so a nested page highlights only its own item.
  const activeHref = items.filter((i) => pathname === i.href || pathname.startsWith(`${i.href}/`)).sort((a, b) => b.href.length - a.href.length)[0]?.href;
  return (
    <nav aria-label={label} className={cn("relative mb-6 flex gap-1 overflow-x-auto rounded-xl border border-border/70 bg-surface/60 px-1.5 pt-1.5 backdrop-blur-sm", className)}>
      {items.map((i) => {
        const active = i.href === activeHref;
        return (
          <Link
            key={i.href}
            href={i.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "-mb-px flex shrink-0 items-center gap-1.5 rounded-lg border-b-2 px-3 py-2.5 text-sm font-medium whitespace-nowrap transition-colors",
              active
                ? "border-primary bg-primary-soft/60 text-foreground"
                : "border-transparent text-muted-foreground hover:bg-surface-subtle hover:text-foreground",
            )}
          >
            {i.label}
            {i.badge ? <span className="rounded-md bg-warning-bg px-1.5 text-[11px] font-semibold text-warning-fg tabular-nums">{i.badge}<span className="sr-only"> waiting</span></span> : null}
          </Link>
        );
      })}
    </nav>
  );
}
