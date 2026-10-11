import Link from "next/link";
import { brand } from "@/config/brand";
import { cn } from "@/lib/utils";

export function LogoMark({ className, inverted }: { className?: string; inverted?: boolean }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={cn("size-7", className)}>
      <rect width="32" height="32" rx="8" className={inverted ? "fill-white/10" : "fill-navy dark:fill-primary-soft"} />
      <path d="M8 21.5V11l8 7 8-7v10.5" fill="none" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" className={inverted ? "stroke-white" : "stroke-white dark:stroke-foreground"} />
      <circle cx="24" cy="21.5" r="2.6" className="fill-intelligence" />
    </svg>
  );
}

export function Logo({ href = "/", inverted, className }: { href?: string; inverted?: boolean; className?: string }) {
  return (
    <Link href={href} className={cn("inline-flex items-center gap-2 rounded-md focus-visible:outline-2 focus-visible:outline-offset-2", className)} aria-label={`${brand.name} home`}>
      <LogoMark inverted={inverted} />
      <span className={cn("text-[17px] font-semibold tracking-tight", inverted ? "text-white" : "text-navy")}>{brand.name}</span>
    </Link>
  );
}
