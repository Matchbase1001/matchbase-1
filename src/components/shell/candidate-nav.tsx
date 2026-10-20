"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

/**
 * The person's navigation changes with their employment status:
 * - seeking: finding work (no accepted offer yet)
 * - getting_started: offer accepted — onboarding for that employment
 * - working: employment activated — timetable, time and pay
 * Job seeking stays available in every stage and is never disclosed to an employer.
 */
export type CandidateStage = "seeking" | "getting_started" | "working";

const NAVS: Record<CandidateStage, { href: string; label: string; badgeKey?: "messages" | "invitations" }[]> = {
  seeking: [
    { href: "/candidate/dashboard", label: "Today" },
    { href: "/candidate/jobs", label: "Find work" },
    { href: "/candidate/applications", label: "Applications" },
    { href: "/candidate/auto-apply", label: "Application assistant" },
    { href: "/candidate/invitations", label: "Invitations", badgeKey: "invitations" },
    { href: "/candidate/messages", label: "Messages", badgeKey: "messages" },
    { href: "/candidate/profile", label: "Profile" },
    { href: "/candidate/availability", label: "Availability" },
    { href: "/candidate/preferences", label: "Preferences" },
    { href: "/candidate/privacy", label: "Privacy" },
    { href: "/candidate/settings", label: "Settings" },
  ],
  getting_started: [
    { href: "/candidate/dashboard", label: "Today" },
    { href: "/candidate/employee", label: "Getting started" },
    { href: "/candidate/jobs", label: "Find work" },
    { href: "/candidate/applications", label: "Applications" },
    { href: "/candidate/messages", label: "Messages", badgeKey: "messages" },
    { href: "/candidate/profile", label: "Profile" },
    { href: "/candidate/privacy", label: "Privacy" },
    { href: "/candidate/settings", label: "Settings" },
  ],
  working: [
    { href: "/candidate/dashboard", label: "Today" },
    { href: "/candidate/employee", label: "My work" },
    { href: "/candidate/employee#pay", label: "Pay" },
    { href: "/candidate/messages", label: "Messages", badgeKey: "messages" },
    { href: "/candidate/profile", label: "Profile" },
    { href: "/candidate/jobs", label: "Find work" },
    { href: "/candidate/applications", label: "Applications" },
    { href: "/candidate/availability", label: "Availability" },
    { href: "/candidate/privacy", label: "Privacy" },
    { href: "/candidate/settings", label: "Settings" },
  ],
};

export function CandidateNav({ badges, stage = "seeking" }: { badges: { messages: number; invitations: number }; stage?: CandidateStage }) {
  const path = usePathname();
  const NAV = NAVS[stage];
  return (
    <nav aria-label="Candidate" className="-mb-px flex gap-1 overflow-x-auto">
      {NAV.map((n) => {
        const active = path === n.href || path.startsWith(`${n.href}/`);
        const count = n.badgeKey ? badges[n.badgeKey] : 0;
        return (
          <Link
            key={n.href + n.label}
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
