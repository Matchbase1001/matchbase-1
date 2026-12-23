"use client";

import { useState } from "react";
import { usePathname } from "next/navigation";
import { Sparkles } from "lucide-react";
import { PremiumIntroDialog } from "@/components/premium/premium-intro-dialog";

/** Shown on Hiring and Teams candidate pages. Private beta greys the button and does not open Premium. */
export function PremiumNavButton({ joined = false, paused = false }: { joined?: boolean; paused?: boolean }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const current = pathname.startsWith("/candidate/premium");
  if (paused) {
    return (
      <button
        type="button"
        disabled
        aria-label="Matchbase Premium, coming soon"
        title="Matchbase Premium is coming soon"
        className="inline-flex h-8 cursor-not-allowed items-center gap-1.5 rounded-full border border-border bg-surface px-2.5 text-xs font-semibold text-muted-foreground/50"
      >
        <Sparkles className="size-3.5" aria-hidden />
        <span className="hidden sm:inline">Matchbase Premium</span>
        <span className="sm:hidden">Premium</span>
        <span className="hidden text-[10px] font-medium sm:inline">Coming soon</span>
      </button>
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
