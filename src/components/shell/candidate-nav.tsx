"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

/** Primary: Today, Work, Pay, Messages, Profile. Job-seeking stays one tap away; URLs unchanged. */
const NAV = [
  { href: "/candidate/dashboard", label: "Today" },
  { href: "/candidate/employee", label: "Work" },
  { href: "/candidate/employee#pay", label: "Pay" },
  { href: "/candidate/messages", label: "Messages", badgeKey: "messages" as const },
  { href: "/candidate/profile", label: "Profile" },
  { href: "/candidate/jobs", label: "Jobs" },
  { href: "/candidate/applications", label: "Applications" },
  { href: "/candidate/invitations", label: "Invitations", badgeKey: "invitations" as const },
  { href: "/candidate/availability", label: "Availability" },
  { href: "/candidate/preferences", label: "Preferences" },
  { href: "/candidate/privacy", label: "Privacy" },
  { href: "/candidate/settings", label: "Settings" },
];

export function CandidateNav({ badges }: { badges: { messages: number; invitations: number } }) {
  const path = usePathname();
  return (
    <nav aria-label="Candidate" className="-mb-px flex gap-1 overflow-x-auto">
      {NAV.map((n) => {
        const active = path === n.href || path.startsWith(`${n.href}/`);
        const count = n.badgeKey ? badges[n.badgeKey] : 0;
        return (
          <Link
            key={n.href}
            href={n.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2.5 text-sm font-medium whitespace-nowrap transition-colors",
              active ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {n.label}
            {count ? (
              <span className="rounded-full bg-warning-bg px-1.5 text-[11px] font-semibold text-warning-fg tabular-nums">
                {count}
                <span className="sr-only"> waiting</span>
              </span>
            ) : null}
          </Link>
        );
      })}
    </nav>
  );
}
