"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const SECTIONS = [
  { href: "/admin-portal", label: "Overview" },
  { href: "/admin-portal/users", label: "Users" },
  { href: "/admin-portal/candidates", label: "Candidates" },
  { href: "/admin-portal/employers", label: "Employers" },
  { href: "/admin-portal/jobs", label: "Jobs" },
  { href: "/admin-portal/verification", label: "Verification" },
  { href: "/admin-portal/reports", label: "Reports" },
  { href: "/admin-portal/audit", label: "Audit log" },
];

export function PortalNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Admin" className="flex flex-col gap-1 px-3 py-3">
      {SECTIONS.map((item) => {
        const active = item.href === "/admin-portal" ? pathname === item.href : pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "rounded-lg px-3 py-2 text-sm",
              active ? "bg-sidebar-accent font-medium text-sidebar-foreground" : "text-sidebar-muted hover:bg-sidebar-accent hover:text-sidebar-foreground",
            )}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
