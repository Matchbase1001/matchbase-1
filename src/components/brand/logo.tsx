"use client";

import Link from "next/link";
import { useId } from "react";
import { brand } from "@/config/brand";
import { cn } from "@/lib/utils";

const LOGO_BLUE = "#0A6BF0";
const LOGO_TEAL = "#25CEAF";
const LOGO_OVERLAP = "#073475";

const LEFT_FIGURE = "M6 34 15 17 24 31.5";
const RIGHT_FIGURE = "M24 31.5 33 17 42 34";

export function LogoMark({ className }: { className?: string }) {
  const maskId = useId();
  return (
    <svg viewBox="0 0 48 40" aria-hidden className={cn("h-7 w-auto", className)}>
      <mask id={maskId} maskUnits="userSpaceOnUse" x="0" y="0" width="48" height="40">
        <path d={RIGHT_FIGURE} fill="none" stroke="white" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" />
      </mask>
      <circle cx="14.5" cy="6" r="5.2" fill={LOGO_BLUE} />
      <circle cx="34" cy="5.9" r="5.6" fill={LOGO_TEAL} />
      <path d={LEFT_FIGURE} fill="none" stroke={LOGO_BLUE} strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" />
      <path d={RIGHT_FIGURE} fill="none" stroke={LOGO_TEAL} strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" />
      <path d={LEFT_FIGURE} fill="none" stroke={LOGO_OVERLAP} strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" mask={`url(#${maskId})`} />
    </svg>
  );
}

export function Wordmark({ inverted, className }: { inverted?: boolean; className?: string }) {
  return (
    <span className={cn("text-[19px] leading-none font-bold tracking-tight", className)}>
      <span className={inverted ? "text-white" : "text-navy"}>{brand.wordmark.lead}</span>
      <span className={inverted ? "text-[#5B8DF5]" : "text-[#0B57DE] dark:text-primary"}>{brand.wordmark.accent}</span>
    </span>
  );
}

export function Logo({ href = "/", inverted, className }: { href?: string; inverted?: boolean; className?: string }) {
  return (
    <Link href={href} className={cn("inline-flex items-center gap-2 rounded-md focus-visible:outline-2 focus-visible:outline-offset-2", className)} aria-label={`${brand.name} home`}>
      <LogoMark />
      <Wordmark inverted={inverted} />
    </Link>
  );
}
