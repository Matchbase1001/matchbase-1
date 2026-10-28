"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

/** The candidate's Me section: profile editing, its employer-facing preview, and account tools. */
export const ME_VIEWS = [
  { href: "/candidate/profile", label: "Profile" },
  { href: "/candidate/profile/preview", label: "Preview profile" },
  { href: "/candidate/availability", label: "Availability" },
  { href: "/candidate/preferences", label: "Preferences" },
  { href: "/candidate/privacy", label: "Privacy" },
  { href: "/candidate/settings", label: "Settings" },
];

/** Contextual secondary navigation inside a primary destination (e.g. Talent → Applicants | Talent pool, Schedule → Roster | Timesheets). */
export function SectionSubnav({ items, label, className }: { items: { href: string; label: string; badge?: number }[]; label: string; className?: string }) {
  const pathname = usePathname();
  // Longest matching href wins, so /candidate/profile/preview highlights
  // "Preview profile" only — not its parent "Profile" too.
  const activeHref = items.filter((i) => pathname === i.href || pathname.startsWith(`${i.href}/`)).sort((a, b) => b.href.length - a.href.length)[0]?.href;
  return (
    <nav aria-label={label} className={cn("mb-5 flex gap-1 overflow-x-auto border-b border-border", className)}>
      {items.map((i) => {
        const active = i.href === activeHref;
        return (
          <Link
            key={i.href}
            href={i.href}
            aria-current={active ? "page" : undefined}
            className={cn("-mb-px flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-medium whitespace-nowrap", active ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}
          >
            {i.label}
            {i.badge ? <span className="rounded-full bg-warning-bg px-1.5 text-[11px] font-semibold text-warning-fg tabular-nums">{i.badge}<span className="sr-only"> waiting</span></span> : null}
          </Link>
        );
      })}
    </nav>
  );
}
