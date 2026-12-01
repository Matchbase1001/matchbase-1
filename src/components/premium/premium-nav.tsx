"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Sparkles } from "lucide-react";

/** Hiring-only. Hidden on Teams routes that share the candidate header. */
export function PremiumNavButton() {
  const pathname = usePathname();
  const params = useSearchParams();
  const teams =
    pathname.startsWith("/candidate/employee") ||
    (pathname.startsWith("/candidate/messages") && params.get("view") === "team") ||
    (pathname.startsWith("/candidate/notifications") && params.get("section") === "my_job");
  if (teams) return null;
  const current = pathname.startsWith("/candidate/premium");
  return (
    <Link
      href="/candidate/premium"
      aria-current={current ? "page" : undefined}
      className="inline-flex h-8 items-center gap-1.5 rounded-full border border-primary/30 bg-primary-soft px-2.5 text-xs font-semibold text-primary hover:border-primary/60"
    >
      <Sparkles className="size-3.5" aria-hidden />
      <span className="hidden sm:inline">Matchbase Premium</span>
      <span className="sm:hidden">Premium</span>
    </Link>
  );
}
