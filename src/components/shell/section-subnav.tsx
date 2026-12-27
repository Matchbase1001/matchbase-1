"use client";

import { createContext, useContext } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { AccountVerificationTone } from "@/lib/profile/verification-centre";
import { cn } from "@/lib/utils";

const VerificationToneContext = createContext<AccountVerificationTone | null>(null);

export function VerificationToneProvider({ tone, children }: { tone: AccountVerificationTone | null; children: React.ReactNode }) {
  return <VerificationToneContext.Provider value={tone}>{children}</VerificationToneContext.Provider>;
}

export function useVerificationTone() {
  return useContext(VerificationToneContext);
}

const VERIFY_TONE: Record<AccountVerificationTone, { mark: string; markOnDark: string; label: string }> = {
  incomplete: { mark: "text-danger-fg", markOnDark: "text-[#e8b0b4]", label: "Not verified" },
  partial: { mark: "text-warning-fg", markOnDark: "text-[#e6c98a]", label: "Verification in progress" },
  complete: { mark: "text-positive-fg", markOnDark: "text-[#9dcec4]", label: "Fully verified" },
};

export function verifyToneStyle(tone: AccountVerificationTone | null) {
  return tone ? VERIFY_TONE[tone] : null;
}

/** Hiring Me: profile editing and job-search account tools. */
export const ME_VIEWS = [
  { href: "/candidate/profile", label: "Profile" },
  { href: "/candidate/verify", label: "Verify" },
  { href: "/candidate/availability", label: "Availability" },
  { href: "/candidate/preferences", label: "Preferences" },
  { href: "/candidate/privacy", label: "Privacy" },
  { href: "/candidate/settings", label: "Settings" },
];

/** Teams Me: account tools shared with Hiring. Workplace tabs stay in the Teams nav. */
export const TEAMS_ME_VIEWS = [
  { href: "/candidate/privacy", label: "Privacy" },
  { href: "/candidate/settings", label: "Settings" },
];

/** Contextual secondary navigation inside a primary destination (e.g. Talent → Applicants | Talent pool, Schedule → Roster | Timesheets). */
export function SectionSubnav({
  items,
  label,
  className,
  disabledHrefs = [],
}: {
  items: { href: string; label: string; badge?: number }[];
  label: string;
  className?: string;
  disabledHrefs?: string[];
}) {
  const pathname = usePathname();
  const verificationTone = useVerificationTone();
  // Longest matching href wins, so a nested page highlights only its own item.
  const activeHref = items.filter((i) => pathname === i.href || pathname.startsWith(`${i.href}/`)).sort((a, b) => b.href.length - a.href.length)[0]?.href;
  return (
    <nav aria-label={label} className={cn("relative mb-6 flex items-center gap-1 overflow-x-auto rounded-xl border border-border/70 bg-surface/60 p-1.5 backdrop-blur-sm", className)}>
      {items.map((i) => {
        const active = i.href === activeHref;
        const tone = i.href === "/candidate/verify" ? verifyToneStyle(verificationTone) : null;
        const disabled = disabledHrefs.includes(i.href);
        const classNameForItem = cn(
          "flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border-b-2 px-3 text-sm font-medium leading-none whitespace-nowrap transition-colors",
          active
            ? "border-primary bg-primary-soft/60 text-foreground"
            : "border-transparent text-muted-foreground hover:bg-surface-subtle hover:text-foreground",
          disabled && "cursor-not-allowed border-transparent text-muted-foreground/45 hover:bg-transparent hover:text-muted-foreground/45",
        );
        const inner = (
          <>
            <span className={disabled ? undefined : tone?.mark}>{i.label}</span>
            {disabled ? <span className="text-[10px] font-medium">Coming soon</span> : null}
            {tone && !disabled ? <span className="sr-only">, {tone.label}</span> : null}
            {i.badge ? <span className="rounded-md bg-warning-bg px-1.5 text-[11px] font-semibold text-warning-fg tabular-nums">{i.badge}<span className="sr-only"> waiting</span></span> : null}
          </>
        );
        if (disabled) {
          return (
            <span key={i.href} aria-disabled="true" title={`${i.label} is unavailable during the private beta`} className={classNameForItem}>
              {inner}
            </span>
          );
        }
        return (
          <Link key={i.href} href={i.href} aria-current={active ? "page" : undefined} className={classNameForItem}>
            {inner}
          </Link>
        );
      })}
    </nav>
  );
}
