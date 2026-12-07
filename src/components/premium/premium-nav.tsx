"use client";

import { useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { Sparkles } from "lucide-react";
import { PremiumIntroDialog } from "@/components/premium/premium-intro-dialog";

/** Hiring-only. Hidden on Teams routes that share the candidate header. */
export function PremiumNavButton({ joined = false, comingSoon = false }: { joined?: boolean; comingSoon?: boolean }) {
  const pathname = usePathname();
  const params = useSearchParams();
  const [open, setOpen] = useState(false);
  const teams =
    pathname.startsWith("/candidate/employee") ||
    (pathname.startsWith("/candidate/messages") && params.get("view") === "team") ||
    (pathname.startsWith("/candidate/notifications") && params.get("section") === "my_job");
  if (teams) return null;
  const current = pathname.startsWith("/candidate/premium");
  if (comingSoon) {
    return (
      <span className="inline-flex items-center gap-1.5">
        <span className="text-[10px] font-medium text-muted-foreground">Coming soon</span>
        <span
          aria-disabled="true"
          title="Matchbase Premium is coming soon"
          className="inline-flex h-8 cursor-not-allowed items-center gap-1.5 rounded-full border border-border bg-surface-subtle px-2.5 text-xs font-semibold text-muted-foreground/60"
        >
          <Sparkles className="size-3.5" aria-hidden />
          <span className="hidden sm:inline">Matchbase Premium</span>
          <span className="sm:hidden">Premium</span>
        </span>
      </span>
    );
  }
  return (
    <>
      <button
        type="button"
        aria-label="Matchbase Premium"
        aria-current={current ? "page" : undefined}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className="inline-flex h-8 items-center gap-1.5 rounded-full border border-primary/30 bg-primary-soft px-2.5 text-xs font-semibold text-primary hover:border-primary/60"
      >
        <Sparkles className="size-3.5" aria-hidden />
        <span className="hidden sm:inline">Matchbase Premium</span>
        <span className="sm:hidden">Premium</span>
      </button>
      <PremiumIntroDialog open={open} onOpenChange={setOpen} joined={joined} />
    </>
  );
}
