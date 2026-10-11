"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";

const TABS = [
  { key: "overview", label: "Overview" },
  { key: "requirements", label: "Requirements" },
  { key: "applications", label: "Applications" },
  { key: "form", label: "Application form" },
  { key: "import", label: "Import" },
  { key: "runs", label: "Matching runs" },
  { key: "details", label: "Details" },
];

export function JobTabs({ jobId, applicationCount }: { jobId: string; applicationCount: number }) {
  const pathname = usePathname();
  const sp = useSearchParams();
  const active = pathname.endsWith("/applications") ? "applications" : (sp.get("tab") ?? "overview");
  return (
    <nav aria-label="Job sections" className="-mb-px flex gap-1 overflow-x-auto border-b border-border">
      {TABS.map((t) => {
        const href = t.key === "applications" ? `/employer/jobs/${jobId}/applications` : t.key === "overview" ? `/employer/jobs/${jobId}` : `/employer/jobs/${jobId}?tab=${t.key}`;
        const on = active === t.key;
        return (
          <Link
            key={t.key}
            href={href}
            aria-current={on ? "page" : undefined}
            className={cn(
              "inline-flex h-10 items-center gap-1.5 border-b-2 px-3 text-sm font-medium whitespace-nowrap transition-colors",
              on ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {t.label}
            {t.key === "applications" ? <span className="rounded bg-neutral-bg px-1.5 text-xs text-neutral-fg tabular-nums">{applicationCount.toLocaleString("en")}</span> : null}
          </Link>
        );
      })}
    </nav>
  );
}
