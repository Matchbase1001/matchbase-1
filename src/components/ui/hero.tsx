import * as React from "react";
import Link from "next/link";
import { SidebarHero } from "@/components/shell/app-page";
import { cn } from "@/lib/utils";

/** The deep-blue panel at the top of Today, Teams and My work (same as the app). */
export function BrandHero({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <SidebarHero className={cn("animate-rise-in mb-6", className)}>
      <div className="p-6 sm:p-8">{children}</div>
    </SidebarHero>
  );
}

/** Small translucent label, e.g. "Next shift · starts in 1h 20m". */
export function HeroChip({ children, dot }: { children: React.ReactNode; dot?: "mint" | "amber" | "red" }) {
  return (
    <span className="inline-flex max-w-full items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold text-white">
      {dot ? <span aria-hidden className={cn("size-2 shrink-0 rounded-full", dot === "mint" ? "bg-mint" : dot === "amber" ? "bg-amber-400" : "bg-red-400")} /> : null}
      <span className="truncate">{children}</span>
    </span>
  );
}

/** Pill link for the hero. `solid` is the mint main action. */
export function HeroLink({ href, children, solid, icon }: { href: string; children: React.ReactNode; solid?: boolean; icon?: React.ReactNode }) {
  return (
    <Link
      href={href}
      className={cn(
        "inline-flex h-10 items-center gap-2 rounded-full px-4 text-sm font-semibold transition-[background-color,transform] active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white [&_svg]:size-4",
        solid ? "bg-mint text-[#04332b] hover:brightness-105" : "bg-white/15 text-white hover:bg-white/25",
      )}
    >
      {icon}
      {children}
    </Link>
  );
}

/** A finished ring with a number in the middle, e.g. 4/5 on shift. */
export function HeroRing({ value, label, sublabel, size = 104 }: { value: number; label: string; sublabel?: string; size?: number }) {
  const stroke = 9;
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(1, value));
  return (
    <div className="relative flex shrink-0 flex-col items-center justify-center" style={{ width: size, height: size }} role="img" aria-label={`${label}${sublabel ? ` ${sublabel}` : ""}`}>
      <svg width={size} height={size} className="absolute inset-0 -rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgb(255 255 255 / 0.18)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--mint)"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circ}
          strokeDashoffset={circ * (1 - v)}
          className="transition-[stroke-dashoffset] duration-700"
        />
      </svg>
      <span className="text-2xl font-bold tracking-tight text-white tabular-nums">{label}</span>
      {sublabel ? <span className="text-xs text-[#bfd3f7]">{sublabel}</span> : null}
    </div>
  );
}
