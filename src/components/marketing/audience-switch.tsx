"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

function currentAudience(pathname: string): "employers" | "employees" | null {
  if (pathname === "/employers" || pathname.startsWith("/employers/")) return "employers";
  if (pathname === "/work" || pathname.startsWith("/work/")) return "employees";
  return null;
}

/** Public audience buttons. Shared product pages stay unselected so Hiring is not labelled as Employees. */
export function AudienceSwitch() {
  const pathname = usePathname() || "/";
  const current = currentAudience(pathname);
  const item = (selected: boolean) =>
    cn(
      "inline-flex h-8 shrink-0 items-center rounded-md px-2 text-xs font-semibold sm:h-9 sm:px-3 sm:text-sm",
      selected ? "bg-primary-soft text-primary" : "text-muted-foreground hover:bg-neutral-bg hover:text-foreground",
    );
  return (
    <div className="flex shrink-0 items-center gap-1" role="navigation" aria-label="Audience">
      <Link href="/employers" aria-current={current === "employers" ? "page" : undefined} className={item(current === "employers")}>
        Employers
      </Link>
      <Link href="/work" aria-current={current === "employees" ? "page" : undefined} className={item(current === "employees")}>
        Employees
      </Link>
    </div>
  );
}
