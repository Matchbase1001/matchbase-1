"use client";

import { Search } from "lucide-react";
import { usePathname, useSearchParams } from "next/navigation";
import { useSyncExternalStore } from "react";
import { workspaceForPath } from "@/components/shell/employer-sidebar";

/** Context-aware topbar search: Hiring → candidates; Teams → people/shifts/requests. */
export function EmployerGlobalSearch() {
  const pathname = usePathname() || "/employer";
  const searchParams = useSearchParams();
  // Defer query-string-dependent label until after hydration to avoid mismatch.
  const search = useSyncExternalStore(
    () => () => {},
    () => searchParams?.toString() ?? "",
    () => "",
  );
  const product = workspaceForPath(pathname, search) ?? "hiring";
  const teams = product === "teams";

  return (
    <form
      action={teams ? "/employer/search" : "/employer/candidates"}
      role="search"
      className="relative min-w-0 max-w-md flex-1"
    >
      <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
      <label htmlFor="global-search" className="sr-only">
        {teams ? "Search people, shifts, requests" : "Search candidates"}
      </label>
      <input
        id="global-search"
        name="q"
        type="search"
        placeholder={teams ? "Search people, shifts, requests…" : "Search candidates by name, skill or job…"}
        className="h-9 w-full min-w-0 rounded-md border border-border bg-surface-subtle pr-3 pl-8 text-sm placeholder:text-muted-foreground focus-visible:border-primary focus-visible:bg-surface focus-visible:outline-2 focus-visible:outline-primary/30"
      />
    </form>
  );
}
